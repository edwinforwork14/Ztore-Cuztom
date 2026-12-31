import type { APIRoute } from "astro";
import { clearSessionCookie, destroySession, getSession, sameOrigin, safeEqual } from "../../../lib/auth";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
	if (!sameOrigin(request)) return new Response("Origen no permitido", { status: 403 });
	const session = await getSession(request);
	if (!session) return new Response(null, { status: 303, headers: { Location: "/admin" } });
	let csrf = "";
	try {
		const form = await request.formData();
		csrf = String(form.get("csrf") || "");
	} catch {}
	if (!safeEqual(csrf, session.csrf)) return new Response("Solicitud no válida", { status: 403 });
	await destroySession(request);
	const url = new URL(request.url);
	return new Response(null, {
		status: 303,
		headers: { Location: "/admin", "Set-Cookie": clearSessionCookie(url) }
	});
};
