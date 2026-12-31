import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureSchema, getPool } from "./db";

export type ProductImageRow = {
	id: number;
	product_id: number;
	view: "back" | "side";
	url: string;
	sort_order: number;
};

export type ProductRow = {
	id: number;
	collection: "shirts" | "monos";
	name: string;
	price: string;
	description: string;
	image: string | null; // frente
	backImage: string | null;
	sideImages: string[];
};

export function uploadDir(): string {
	return path.resolve(process.env.UPLOAD_DIR || "data/uploads");
}

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export function validateProduct(input: {
	collection: string;
	name: string;
	price: string;
	description: string;
}): { ok: true; value: { collection: "shirts" | "monos"; name: string; price: number; description: string } } | { ok: false; error: string } {
	const collection = input.collection;
	if (collection !== "shirts" && collection !== "monos") return { ok: false, error: "Colección no válida." };
	const name = input.name.trim();
	if (name.length < 1 || name.length > 80) return { ok: false, error: "El nombre debe tener entre 1 y 80 caracteres." };
	const price = Number(String(input.price).replace(",", "."));
	if (!Number.isFinite(price) || price < 0 || price > 100000) return { ok: false, error: "El precio no es válido." };
	const description = input.description.trim();
	if (description.length > 400) return { ok: false, error: "La descripción no puede pasar de 400 caracteres." };
	return { ok: true, value: { collection, name, price: Math.round(price * 100) / 100, description } };
}

function detectImage(buf: Buffer): { ext: string; mime: string } | null {
	if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
		return { ext: "png", mime: "image/png" };
	}
	if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
		return { ext: "jpg", mime: "image/jpeg" };
	}
	if (buf.length > 12 && buf.subarray(0, 4).toString("ascii") === "RIFF" && buf.subarray(8, 12).toString("ascii") === "WEBP") {
		return { ext: "webp", mime: "image/webp" };
	}
	return null;
}

function supabaseConfig(): { url: string; key: string; bucket: string } | null {
	const url = (process.env.SUPABASE_URL || "").trim().replace(/\/$/, "");
	const key = (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SECRET_KEY || "").trim();
	const bucket = (process.env.SUPABASE_STORAGE_BUCKET || "products").trim();
	if (!url || !key) return null;
	return { url, key, bucket };
}

async function ensureBucket(cfg: { url: string; key: string; bucket: string }): Promise<void> {
	try {
		const res = await fetch(`${cfg.url}/storage/v1/bucket`, {
			method: "POST",
			headers: {
				Authorization: `Bearer ${cfg.key}`,
				"Content-Type": "application/json",
				apikey: cfg.key
			},
			body: JSON.stringify({ id: cfg.bucket, name: cfg.bucket, public: true })
		});
		// 409 = already exists; ignore
		if (!res.ok && res.status !== 409) {
			// try to continue anyway
		}
	} catch {
		// ignore
	}
}

async function uploadToSupabase(
	cfg: { url: string; key: string; bucket: string },
	filename: string,
	buf: Buffer,
	mime: string
): Promise<string | null> {
	await ensureBucket(cfg);
	const res = await fetch(`${cfg.url}/storage/v1/object/${cfg.bucket}/${filename}`, {
		method: "POST",
		headers: {
			Authorization: `Bearer ${cfg.key}`,
			"Content-Type": mime,
			apikey: cfg.key,
			"x-upsert": "true"
		},
		body: buf
	});
	if (!res.ok) return null;
	return `${cfg.url}/storage/v1/object/public/${cfg.bucket}/${filename}`;
}

export async function saveImage(file: File): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
	if (file.size === 0) return { ok: false, error: "La imagen está vacía." };
	if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "La imagen no puede pesar más de 4 MB." };
	const buf = Buffer.from(await file.arrayBuffer());
	const info = detectImage(buf);
	if (!info) return { ok: false, error: "Solo se permiten imágenes PNG, JPG o WEBP." };

	const filename = randomBytes(16).toString("hex") + "." + info.ext;

	const cfg = supabaseConfig();
	if (cfg) {
		const url = await uploadToSupabase(cfg, filename, buf, info.mime);
		if (url) return { ok: true, url };
		// fall through to local if upload failed
	}

	const dir = uploadDir();
	await mkdir(dir, { recursive: true });
	await writeFile(path.join(dir, filename), buf, { mode: 0o644 });
	return { ok: true, url: "/uploads/" + filename };
}

export function validUploadName(name: string): boolean {
	return /^[a-f0-9]{32}\.(png|jpg|webp)$/.test(name);
}

export function mimeForName(name: string): string {
	if (name.endsWith(".png")) return "image/png";
	if (name.endsWith(".jpg")) return "image/jpeg";
	return "image/webp";
}

export async function listProducts(): Promise<ProductRow[]> {
	await ensureSchema();
	const res = await getPool().query(
		"SELECT id, collection, name, price, description, image FROM products ORDER BY collection ASC, sort_order ASC, id ASC"
	);
	const rows = res.rows;
	if (rows.length === 0) return [];
	const ids = rows.map((r) => r.id);
	const imgRes = await getPool().query(
		"SELECT id, product_id, view, url, sort_order FROM product_images WHERE product_id = ANY($1::int[]) ORDER BY sort_order ASC, id ASC",
		[ids]
	);
	const backBy = new Map<number, string>();
	const sidesBy = new Map<number, string[]>();
	for (const im of imgRes.rows) {
		if (im.view === "back") {
			if (!backBy.has(im.product_id)) backBy.set(im.product_id, im.url);
		} else {
			const list = sidesBy.get(im.product_id) || [];
			list.push(im.url);
			sidesBy.set(im.product_id, list);
		}
	}
	return rows.map((r) => ({
		...r,
		backImage: backBy.get(r.id) || null,
		sideImages: sidesBy.get(r.id) || []
	}));
}

export async function createProduct(v: {
	collection: "shirts" | "monos";
	name: string;
	price: number;
	description: string;
	image: string | null;
}): Promise<number> {
	await ensureSchema();
	const res = await getPool().query(
		"INSERT INTO products (collection, name, price, description, image) VALUES ($1, $2, $3, $4, $5) RETURNING id",
		[v.collection, v.name, v.price, v.description, v.image]
	);
	return res.rows[0].id as number;
}

export async function updateProduct(
	id: number,
	v: { collection: "shirts" | "monos"; name: string; price: number; description: string; image?: string | null }
): Promise<void> {
	await ensureSchema();
	if (v.image !== undefined) {
		await getPool().query(
			"UPDATE products SET collection = $1, name = $2, price = $3, description = $4, image = $5, updated_at = NOW() WHERE id = $6",
			[v.collection, v.name, v.price, v.description, v.image, id]
		);
	} else {
		await getPool().query(
			"UPDATE products SET collection = $1, name = $2, price = $3, description = $4, updated_at = NOW() WHERE id = $5",
			[v.collection, v.name, v.price, v.description, id]
		);
	}
}

export async function deleteProduct(id: number): Promise<void> {
	await ensureSchema();
	await getPool().query("DELETE FROM products WHERE id = $1", [id]);
}

export async function listProductImages(productId: number): Promise<ProductImageRow[]> {
	await ensureSchema();
	const res = await getPool().query(
		"SELECT id, product_id, view, url, sort_order FROM product_images WHERE product_id = $1 ORDER BY sort_order ASC, id ASC",
		[productId]
	);
	return res.rows;
}

export async function addProductImage(productId: number, view: "back" | "side", url: string, sortOrder = 0): Promise<void> {
	await ensureSchema();
	await getPool().query(
		"INSERT INTO product_images (product_id, view, url, sort_order) VALUES ($1, $2, $3, $4)",
		[productId, view, url, sortOrder]
	);
}

export async function deleteProductImages(productId: number, view?: "back" | "side"): Promise<void> {
	await ensureSchema();
	if (view) {
		await getPool().query("DELETE FROM product_images WHERE product_id = $1 AND view = $2", [productId, view]);
	} else {
		await getPool().query("DELETE FROM product_images WHERE product_id = $1", [productId]);
	}
}
