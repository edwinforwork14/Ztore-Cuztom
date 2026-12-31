import type { APIRoute } from "astro";
import { getSession, sameOrigin, safeEqual } from "../../../lib/auth";
import { getPool } from "../../../lib/db";
import { addProductImage, createProduct, deleteProduct, deleteProductImages, listProductImages, saveImage, updateProduct, validateProduct } from "../../../lib/products";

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

	const collection = String(form.get("collection") || "");

	// Frente (obligatorio)
	let frontUrl: string | null | undefined = undefined;
	const frontFile = form.get("image");
	if (frontFile instanceof File && frontFile.size > 0) {
		const saved = await saveImage(frontFile);
		if (!saved.ok) return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
		frontUrl = saved.url;
	}
	const removeFront = String(form.get("removeImage") || "") === "1";
	if (removeFront) frontUrl = null;

	// Espalda (opcional, máx. 1)
	let backUrl: string | null | undefined = undefined;
	const backFile = form.get("backImage");
	if (backFile instanceof File && backFile.size > 0) {
		const saved = await saveImage(backFile);
		if (!saved.ok) return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
		backUrl = saved.url;
	}
	const removeBack = String(form.get("removeBackImage") || "") === "1";
	if (removeBack) backUrl = null;

	// Lado (opcional, máx. 2) - solo camisetas
	const sideFiles: File[] = [];
	const sideRaw = form.getAll("sideImage");
	for (const f of sideRaw) {
		if (f instanceof File && f.size > 0) sideFiles.push(f);
	}
	const sideUrls: string[] = [];
	for (const f of sideFiles) {
		const saved = await saveImage(f);
		if (!saved.ok) return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
		sideUrls.push(saved.url);
	}
	const removeSides = String(form.get("removeSideImages") || "") === "1";

	// Validaciones de imágenes
	if (action === "create") {
		if (!frontUrl) {
			return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
		}
	}
	if (collection === "monos") {
		sideUrls.length = 0;
	}
	if (sideUrls.length > 2) {
		return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
	}

	try {
		if (action === "create") {
			const newId = await createProduct({ ...check.value, image: frontUrl as string });
			if (backUrl) await addProductImage(newId, "back", backUrl);
			let order = 0;
			for (const u of sideUrls) await addProductImage(newId, "side", u, order++);
			return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=created" } });
		}
		if (action === "update") {
			if (!Number.isInteger(id) || id <= 0) return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });

			// Frente: si se intenta quitar, verificar que haya uno existente o nuevo
			let finalFront: string | null | undefined = frontUrl;
			if (finalFront === undefined) finalFront = undefined; // mantener existente
			if (finalFront === null) {
				// quitar frente no permitido: si no hay nuevo, mantener existente (no borrar)
				finalFront = undefined;
			}

			if (finalFront === undefined) {
				const cur = await getPool().query("SELECT image FROM products WHERE id = $1", [id]);
				if (!cur.rows[0]?.image) {
					return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
				}
			}
			await updateProduct(id, { ...check.value, image: finalFront });

			// Espalda
			if (removeBack) await deleteProductImages(id, "back");
			else if (backUrl) {
				await deleteProductImages(id, "back");
				await addProductImage(id, "back", backUrl);
			}

			// Lado
			if (removeSides) await deleteProductImages(id, "side");
			if (sideUrls.length > 0) {
				// contar existentes
				const imgs = await listProductImages(id);
				const existing = imgs.filter((x) => x.view === "side").length;
				if (existing + sideUrls.length > 2) {
					return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
				}
				let order = existing;
				for (const u of sideUrls) await addProductImage(id, "side", u, order++);
			}

			return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=updated" } });
		}
	} catch {
		return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=error" } });
	}
	return new Response(null, { status: 303, headers: { Location: "/admin/productos?msg=bad" } });
};
