import type { APIRoute } from "astro";
import { getSession, sameOrigin, safeEqual } from "../../../lib/auth";
import { createProduct, deleteProduct, saveImage, updateProduct, validateProduct } from "../../../lib/products";

export const prerender = false;

export const POST: APIRoute = async ({ request }) => {
	if (!sameOrigin(request)) return new Response("Origen no permitido", { status: 403 });
	const session = await getSession(request);
	if (!session) return new Response(null, { status: 303, headers: { Location: "/admin" } });

	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
	}

	const csrf = String(form.get("csrf") || "");
	if (!safeEqual(csrf, session.csrf)) return new Response("Solicitud no válida", { status: 403 });

	const action = String(form.get("action") || "");
	const idRaw = String(form.get("id") || "");
	const id = Number(idRaw);

	if (action === "delete") {
		if (!Number.isInteger(id) || id <= 0) return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
		try {
			await deleteProduct(id);
			return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=deleted" } });
		} catch {
			return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=error" } });
		}
	}

	const check = validateProduct({
		collection: String(form.get("collection") || ""),
		name: String(form.get("name") || ""),
		price: String(form.get("price") || ""),
		description: String(form.get("description") || "")
	});
	if (!check.ok) {
		return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
	}

	let imageUrl: string | null | undefined = undefined;
	const file = form.get("image");
	if (file instanceof File && file.size > 0) {
		const saved = await saveImage(file);
		if (!saved.ok) return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
		imageUrl = saved.url;
	}
	const removeImage = String(form.get("removeImage") || "") === "1";
	if (removeImage) imageUrl = null;
	if (imageUrl === undefined && action === "create") imageUrl = null;

	try {
		if (action === "create") {
			await createProduct({ ...check.value, image: imageUrl ?? null });
			return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=created" } });
		}
		if (action === "update") {
			if (!Number.isInteger(id) || id <= 0) return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
			await updateProduct(id, { ...check.value, image: imageUrl });
			return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=updated" } });
		}
	} catch {
		return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=error" } });
	}
	return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
};
