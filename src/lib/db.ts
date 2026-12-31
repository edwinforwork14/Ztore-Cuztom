import pg from "pg";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { DEFAULT_COLLECTIONS, buildCollections, type Collection } from "./defaults";

const { Pool } = pg;

let pool: pg.Pool | null = null;
let schemaReady: Promise<void> | null = null;

export function getPool(): pg.Pool {
	if (pool) return pool;
	const connectionString = process.env.DATABASE_URL || "postgres://zstore:zstore_dev_password@localhost:55433/zstore";
	const useSsl = /sslmode=require/i.test(connectionString) || process.env.PGSSL === "require";
	pool = new Pool({
		connectionString,
		max: 10,
		ssl: useSsl ? { rejectUnauthorized: false } : undefined
	});
	return pool;
}

export function ensureSchema(): Promise<void> {
	if (schemaReady) return schemaReady;
	schemaReady = (async () => {
		const schemaPath = fileURLToPath(new URL("../../db/schema.sql", import.meta.url));
		const sql = await readFile(schemaPath, "utf8");
		await getPool().query(sql);
	})().catch((err) => {
		schemaReady = null;
		throw err;
	});
	return schemaReady;
}

export async function getStoreCollections(): Promise<Record<"shirts" | "monos", Collection>> {
	try {
		await ensureSchema();
		const res = await getPool().query(
			"SELECT id, collection, name, price, description, image FROM products ORDER BY sort_order ASC, id ASC"
		);
		if (res.rows.length === 0) return DEFAULT_COLLECTIONS;
		const ids = res.rows.map((r) => r.id);
		const imgRes = await getPool().query(
			"SELECT product_id, view, url FROM product_images WHERE product_id = ANY($1::int[]) ORDER BY sort_order ASC, id ASC",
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
		const rows = res.rows.map((r) => ({
			...r,
			backImage: backBy.get(r.id) || null,
			sideImages: sidesBy.get(r.id) || []
		}));
		const cols = buildCollections(rows);
		for (const key of ["shirts", "monos"] as const) {
			if (cols[key].products.length === 0) cols[key].products = DEFAULT_COLLECTIONS[key].products;
		}
		return cols;
	} catch {
		return DEFAULT_COLLECTIONS;
	}
}
