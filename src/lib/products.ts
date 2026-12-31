import { randomBytes } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { ensureSchema, getPool } from "./db";

export type ProductRow = {
	id: number;
	collection: "shirts" | "monos";
	name: string;
	price: string;
	description: string;
	image: string | null;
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

export async function saveImage(file: File): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
	if (file.size === 0) return { ok: false, error: "La imagen está vacía." };
	if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "La imagen no puede pesar más de 4 MB." };
	const buf = Buffer.from(await file.arrayBuffer());
	const info = detectImage(buf);
	if (!info) return { ok: false, error: "Solo se permiten imágenes PNG, JPG o WEBP." };
	const dir = uploadDir();
	await mkdir(dir, { recursive: true });
	const filename = randomBytes(16).toString("hex") + "." + info.ext;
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
	return res.rows;
}

export async function createProduct(v: {
	collection: "shirts" | "monos";
	name: string;
	price: number;
	description: string;
	image: string | null;
}): Promise<void> {
	await ensureSchema();
	await getPool().query(
		"INSERT INTO products (collection, name, price, description, image) VALUES ($1, $2, $3, $4, $5)",
		[v.collection, v.name, v.price, v.description, v.image]
	);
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
