import type { APIRoute } from "astro";
import { redirectTo, requireAdminForm } from "../../../lib/adminGuard";
import { ensureSchema, getPool } from "../../../lib/db";
import { hashPassword, verifyPassword } from "../../../lib/auth";
import { saveSettings } from "../../../lib/settings";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
	const auth = await requireAdminForm(request, "/admin/configuracion");
	if (!auth.ok) return auth.response;
	const { form, session } = auth;
	const action = String(form.get("action") || "");

	if (action === "settings") {
		const saved = await saveSettings({
			store_name: form.get("store_name"),
			contact_phone: form.get("contact_phone"),
			payment_details: form.get("payment_details"),
			order_note: form.get("order_note")
		});
		return redirectTo("/admin/configuracion?msg=" + (saved.ok ? "saved" : "bad"));
	}

	if (action === "password") {
		const current = String(form.get("current_password") || "");
		const next = String(form.get("new_password") || "");
		const confirm = String(form.get("confirm_password") || "");
		if (next.length < 10 || next.length > 200) return redirectTo("/admin/configuracion?msg=pwshort");
		if (next !== confirm) return redirectTo("/admin/configuracion?msg=pwmatch");
		if (current === next) return redirectTo("/admin/configuracion?msg=pwsame");
		try {
			await ensureSchema();
			const res = await getPool().query("SELECT password_hash FROM admin_users WHERE id = $1", [session.userId]);
			const row = res.rows[0];
			if (!row) return redirectTo("/admin/configuracion?msg=bad");
			const valid = await verifyPassword(current, row.password_hash);
			if (!valid) return redirectTo("/admin/configuracion?msg=pwbad");
			const hash = await hashPassword(next);
			await getPool().query("UPDATE admin_users SET password_hash = $1 WHERE id = $2", [hash, session.userId]);
			await getPool().query("DELETE FROM admin_sessions WHERE user_id = $1 AND id <> $2", [
				session.userId,
				session.sessionId
			]);
			return redirectTo("/admin/configuracion?msg=password");
		} catch {
			return redirectTo("/admin/configuracion?msg=bad");
		}
	}

	return redirectTo("/admin/configuracion?msg=bad");
};
