import type { APIRoute } from "astro";
import { ensureSchema, getPool } from "../../../lib/db";
import { createSession, rateLimit, clearRateLimit, sessionCookie, verifyPassword } from "../../../lib/auth";

export const prerender = false;

export const POST: APIRoute = async ({ request, clientAddress, redirect }) => {
	const ip = clientAddress || "unknown";
	const limit = rateLimit("login:" + ip, 5, 15 * 60 * 1000);
	if (!limit.ok) {
		return redirect("/admin?error=rate", 303);
	}

	let email = "";
	let password = "";
	try {
		const form = await request.formData();
		email = String(form.get("email") || "").trim().toLowerCase();
		password = String(form.get("password") || "");
	} catch {
		return redirect("/admin?error=1", 303);
	}

	if (!email || !password || email.length > 120 || password.length > 200) {
		return redirect("/admin?error=1", 303);
	}

	try {
		await ensureSchema();
		const res = await getPool().query("SELECT id, password_hash FROM admin_users WHERE email = $1", [email]);
		const user = res.rows[0];
		const valid = user ? await verifyPassword(password, user.password_hash) : false;
		if (!user || !valid) {
			return redirect("/admin?error=1", 303);
		}
		clearRateLimit("login:" + ip);
		const session = await createSession(user.id);
		const url = new URL(request.url);
		return new Response(null, {
			status: 303,
			headers: {
				Location: "/admin",
				"Set-Cookie": sessionCookie(session.token, session.maxAge, url)
			}
		});
	} catch {
		return redirect("/admin?error=1", 303);
	}
};
