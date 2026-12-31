import { ensureSchema, getPool } from "./db";

export const DEFAULT_SETTINGS: Record<string, string> = {
	store_name: "ZStore",
	contact_phone: "",
	payment_details: "Pago Móvil, Zelle o Binance. Te enviamos los datos al confirmar tu pedido.",
	order_note: "Te contactamos por WhatsApp para confirmar talla, envío y pago."
};

const LIMITS: Record<string, number> = {
	store_name: 60,
	contact_phone: 40,
	payment_details: 600,
	order_note: 300
};

export type Settings = Record<string, string>;

export async function getSettings(): Promise<Settings> {
	const out = { ...DEFAULT_SETTINGS };
	try {
		await ensureSchema();
		const res = await getPool().query("SELECT key, value FROM settings");
		for (const row of res.rows) {
			if (row.key in DEFAULT_SETTINGS) out[row.key] = row.value;
		}
	} catch {}
	return out;
}

export async function saveSettings(input: Record<string, unknown>): Promise<{ ok: boolean }> {
	const values: [string, string][] = [];
	for (const key of Object.keys(DEFAULT_SETTINGS)) {
		if (!(key in input)) continue;
		const raw = String(input[key] ?? "").trim();
		if (raw.length > (LIMITS[key] || 300)) return { ok: false };
		values.push([key, raw]);
	}
	if (values.length === 0) return { ok: false };
	try {
		await ensureSchema();
		const client = await getPool().connect();
		try {
			await client.query("BEGIN");
			for (const [key, value] of values) {
				await client.query(
					"INSERT INTO settings (key, value, updated_at) VALUES ($1, $2, NOW()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()",
					[key, value]
				);
			}
			await client.query("COMMIT");
		} catch (err) {
			await client.query("ROLLBACK");
			throw err;
		} finally {
			client.release();
		}
		return { ok: true };
	} catch {
		return { ok: false };
	}
}
