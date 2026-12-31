import type { APIRoute } from "astro";
import { redirectTo, requireAdminForm } from "../../../lib/adminGuard";
import { addManualMovement, deleteMovement } from "../../../lib/orders";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
	const auth = await requireAdminForm(request, "/admin/contabilidad");
	if (!auth.ok) return auth.response;
	const { form } = auth;
	const action = String(form.get("action") || "");

	if (action === "add") {
		const result = await addManualMovement({
			kind: form.get("kind"),
			amount: form.get("amount"),
			method: form.get("method"),
			note: form.get("note")
		});
		return redirectTo("/admin/contabilidad?msg=" + (result.ok ? "added" : "bad"));
	}

	if (action === "delete") {
		const id = Number(String(form.get("id") || ""));
		const ok = await deleteMovement(id);
		return redirectTo("/admin/contabilidad?msg=" + (ok ? "deleted" : "bad"));
	}

	return redirectTo("/admin/contabilidad?msg=bad");
};
