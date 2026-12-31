import { randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { promisify } from "node:util";
import { ensureSchema, getPool } from "./db";

const scrypt = promisify(scryptCb) as (password: string, salt: Buffer, keylen: number) => Promise<Buffer>;

export const SESSION_COOKIE = "zstore_session";
const SESSION_DAYS = 7;

export async function hashPassword(password: string): Promise<string> {
	const salt = randomBytes(16);
	const hash = await scrypt(password, salt, 64);
	return "scrypt:" + salt.toString("hex") + ":" + hash.toString("hex");
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
	const parts = stored.split(":");
	if (parts.length !== 3 || parts[0] !== "scrypt") return false;
	try {
		const salt = Buffer.from(parts[1], "hex");
		const expected = Buffer.from(parts[2], "hex");
		const actual = await scrypt(password, salt, expected.length);
		return actual.length === expected.length && timingSafeEqual(actual, expected);
	} catch {
		return false;
	}
}

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

export type AdminSession = { sessionId: number; userId: number; email: string; csrf: string };

export async function createSession(userId: number): Promise<{ token: string; csrf: string; maxAge: number }> {
	await ensureSchema();
	const token = randomBytes(32).toString("hex");
	const csrf = randomBytes(24).toString("hex");
	const days = SESSION_DAYS;
	await getPool().query(
		"INSERT INTO admin_sessions (user_id, token_hash, csrf_token, expires_at) VALUES ($1, $2, $3, NOW() + ($4 || ' days')::interval)",
		[userId, sha256(token), csrf, String(days)]
	);
	return { token, csrf, maxAge: days * 24 * 60 * 60 };
}

export async function getSession(request: Request): Promise<AdminSession | null> {
	const cookie = request.headers.get("cookie") || "";
	const match = cookie.match(new RegExp("(?:^|;\\s*)" + SESSION_COOKIE + "=([a-f0-9]{64})"));
	if (!match) return null;
	try {
		await ensureSchema();
		const res = await getPool().query(
			`SELECT s.id AS session_id, s.user_id, s.csrf_token, u.email
			 FROM admin_sessions s JOIN admin_users u ON u.id = s.user_id
			 WHERE s.token_hash = $1 AND s.expires_at > NOW()`,
			[sha256(match[1])]
		);
		if (res.rows.length === 0) return null;
		const row = res.rows[0];
		return { sessionId: row.session_id, userId: row.user_id, email: row.email, csrf: row.csrf_token };
	} catch {
		return null;
	}
}

export async function destroySession(request: Request): Promise<void> {
	const cookie = request.headers.get("cookie") || "";
	const match = cookie.match(new RegExp("(?:^|;\\s*)" + SESSION_COOKIE + "=([a-f0-9]{64})"));
	if (!match) return;
	try {
		await ensureSchema();
		await getPool().query("DELETE FROM admin_sessions WHERE token_hash = $1", [sha256(match[1])]);
	} catch {}
}

export function sessionCookie(token: string, maxAge: number, url: URL): string {
	const secure = url.protocol === "https:" || process.env.NODE_ENV === "production";
	return (
		SESSION_COOKIE +
		"=" +
		token +
		"; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
		maxAge +
		(secure ? "; Secure" : "")
	);
}

export function clearSessionCookie(url: URL): string {
	const secure = url.protocol === "https:" || process.env.NODE_ENV === "production";
	return SESSION_COOKIE + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + (secure ? "; Secure" : "");
}

/** Reject requests from another origin (extra CSRF layer on top of the token). */
export function sameOrigin(request: Request): boolean {
	const origin = request.headers.get("origin");
	if (!origin) return true;
	try {
		const host = request.headers.get("host");
		return new URL(origin).host === host;
	} catch {
		return false;
	}
}

export function safeEqual(a: string, b: string): boolean {
	const bufA = Buffer.from(a);
	const bufB = Buffer.from(b);
	return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}

type Bucket = { count: number; resetAt: number };
const buckets = new Map<string, Bucket>();

export function rateLimit(key: string, max: number, windowMs: number): { ok: boolean; retryAfter: number } {
	const now = Date.now();
	const bucket = buckets.get(key);
	if (!bucket || bucket.resetAt <= now) {
		buckets.set(key, { count: 1, resetAt: now + windowMs });
		return { ok: true, retryAfter: 0 };
	}
	bucket.count += 1;
	if (bucket.count > max) return { ok: false, retryAfter: Math.ceil((bucket.resetAt - now) / 1000) };
	return { ok: true, retryAfter: 0 };
}

export function clearRateLimit(key: string): void {
	buckets.delete(key);
}
