import type { APIRoute } from "astro";
import { redirectTo, requireAdminForm } from "../../../lib/adminGuard";
import { addPayment, updateOrderStatus } from "../../../lib/orders";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
	const auth = await requireAdminForm(request, "/admin/pedidos");
	if (!auth.ok) return auth.response;
	const { form } = auth;
	const action = String(form.get("action") || "");
	const id = Number(String(form.get("id") || ""));

	if (action === "status") {
		const status = String(form.get("status") || "");
		const ok = await updateOrderStatus(id, status);
		return redirectTo("/admin/pedidos?msg=" + (ok ? "updated" : "bad"));
	}

	if (action === "payment") {
		const result = await addPayment({
			orderId: id,
			amount: form.get("amount"),
			method: form.get("method"),
			note: form.get("note")
		});
		const focus = Number.isInteger(id) && id > 0 ? "#pedido-" + id : "";
		return redirectTo("/admin/pedidos?msg=" + (result.ok ? "paid" : "payerror") + focus);
	}

	return redirectTo("/admin/pedidos?msg=bad");
};
