import type { APIRoute } from "astro";
import { rateLimit, sameOrigin } from "../../lib/auth";
import { createOrder } from "../../lib/orders";

export const prerender = false;

const json = (status: number, body: Record<string, unknown>) =>
	new Response(JSON.stringify(body), {
		status,
		headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }
	});

export const POST: APIRoute = async ({ request, clientAddress }) => {
	if (!sameOrigin(request)) return json(403, { ok: false, error: "Origen no permitido." });
	const ip = clientAddress || "unknown";
	const limit = rateLimit("order:" + ip, 12, 10 * 60 * 1000);
	if (!limit.ok) return json(429, { ok: false, error: "Demasiados pedidos seguidos. Espera unos minutos." });

	const length = Number(request.headers.get("content-length") || 0);
	if (length > 20000) return json(413, { ok: false, error: "La solicitud es demasiado grande." });

	let body: Record<string, unknown>;
	try {
		body = (await request.json()) as Record<string, unknown>;
	} catch {
		return json(400, { ok: false, error: "Solicitud no válida." });
	}

	const result = await createOrder({
		customer_name: body.customer_name,
		customer_phone: body.customer_phone,
		customer_email: body.customer_email,
		delivery: body.delivery,
		note: body.note,
		items: body.items
	});
	if (!result.ok) return json(400, { ok: false, error: result.error });
	return json(201, { ok: true, code: result.code, total: result.total });
};
