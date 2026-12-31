import { getSession, sameOrigin, safeEqual, type AdminSession } from "./auth";

export type AdminFormResult =
	| { ok: true; session: AdminSession; form: FormData }
	| { ok: false; response: Response };

/** Valida origen, sesión y token CSRF antes de procesar un formulario de admin. */
export async function requireAdminForm(request: Request, redirectPath: string): Promise<AdminFormResult> {
	if (!sameOrigin(request)) {
		return { ok: false, response: new Response("Origen no permitido", { status: 403 }) };
	}
	const session = await getSession(request);
	if (!session) {
		return { ok: false, response: new Response(null, { status: 303, headers: { Location: "/admin" } }) };
	}
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return { ok: false, response: new Response(null, { status: 303, headers: { Location: redirectPath + "?msg=bad" } }) };
	}
	const csrf = String(form.get("csrf") || "");
	if (!safeEqual(csrf, session.csrf)) {
		return { ok: false, response: new Response("Solicitud no válida", { status: 403 }) };
	}
	return { ok: true, session, form };
}

export function redirectTo(location: string): Response {
	return new Response(null, { status: 303, headers: { Location: location } });
}
