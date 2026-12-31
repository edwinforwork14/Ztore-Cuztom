import pg from "pg";
import { randomBytes, scryptSync } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

async function loadEnv() {
	try {
		const text = await readFile(path.join(root, ".env"), "utf8");
		for (const line of text.split(/\r?\n/)) {
			const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
			if (!m) continue;
			if (!(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^"|"$/g, "");
		}
	} catch {}
}

await loadEnv();

const connectionString = process.env.DATABASE_URL || "postgres://zstore:zstore_dev_password@localhost:55433/zstore";
const useSsl = /sslmode=require/i.test(connectionString) || process.env.PGSSL === "require";
const pool = new pg.Pool({ connectionString, ssl: useSsl ? { rejectUnauthorized: false } : undefined });

const schema = await readFile(path.join(root, "db", "schema.sql"), "utf8");
await pool.query(schema);

const defaults = {
	shirts: [
		["Sombra 01", 29.9, "Camiseta negra de algodón pesado con estampado lateral."],
		["Hueso", 29.9, "Base clara y suave, ideal para diseños minimalistas."],
		["Ceniza", 31.9, "Gris medio con caída relajada y costuras reforzadas."],
		["Humo", 31.9, "Tono oscuro lavado con un acabado urbano."],
		["Niebla", 33.9, "Gris claro con impresión a contraste suave."],
		["Grafito", 33.9, "Oscuro profundo con tacto mate y corte recto."],
		["Nube", 29.9, "Blanco roto, ligero y fresco para todos los días."],
		["Arena", 32.9, "Beige cálido con estampado en tono tierra."],
		["Asfalto", 34.9, "Gris carbón resistente, hecho para durar."],
		["Noche", 34.9, "Negro total con logo discreto en el pecho."]
	],
	monos: [
		["Mono Sombra 01", 39.9, "Mono de algodón pesado con estampado lateral."],
		["Mono Hueso", 39.9, "Base clara y suave, ideal para diseños minimalistas."],
		["Mono Ceniza", 41.9, "Gris medio con caída relajada y costuras reforzadas."],
		["Mono Humo", 41.9, "Tono oscuro lavado con un acabado urbano."],
		["Mono Niebla", 43.9, "Gris claro con impresión a contraste suave."],
		["Mono Grafito", 43.9, "Oscuro profundo con tacto mate y corte recto."],
		["Mono Nube", 38.9, "Blanco roto, ligero y fresco para todos los días."],
		["Mono Arena", 42.9, "Beige cálido con estampado en tono tierra."],
		["Mono Asfalto", 44.9, "Gris carbón resistente, hecho para durar."],
		["Mono Noche", 44.9, "Negro total con logo discreto en el pecho."]
	]
};

const count = await pool.query("SELECT COUNT(*)::int AS n FROM products");
if (count.rows[0].n === 0) {
	for (const [collection, items] of Object.entries(defaults)) {
		let order = 0;
		for (const [name, price, description] of items) {
			await pool.query(
				"INSERT INTO products (collection, name, price, description, sort_order) VALUES ($1, $2, $3, $4, $5)",
				[collection, name, price, description, order++]
			);
		}
	}
	console.log("Productos iniciales insertados (20).");
} else {
	console.log("La tabla products ya tiene datos; no se insertan productos iniciales.");
}

const email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD || "";
if (!email || !password) {
	console.log("Falta ADMIN_EMAIL o ADMIN_PASSWORD en .env; no se creó admin.");
} else if (password.length < 8) {
	console.log("ADMIN_PASSWORD debe tener al menos 8 caracteres; no se creó admin.");
} else {
	const salt = randomBytes(16);
	const hash = scryptSync(password, salt, 64);
	const stored = "scrypt:" + salt.toString("hex") + ":" + hash.toString("hex");
	const existing = await pool.query("SELECT id FROM admin_users WHERE email = $1", [email]);
	if (existing.rows.length === 0) {
		await pool.query("INSERT INTO admin_users (email, password_hash) VALUES ($1, $2)", [email, stored]);
		console.log("Admin creado:", email);
	} else {
		await pool.query("UPDATE admin_users SET password_hash = $1 WHERE email = $2", [stored, email]);
		console.log("Admin actualizado:", email);
	}
}

await pool.end();
