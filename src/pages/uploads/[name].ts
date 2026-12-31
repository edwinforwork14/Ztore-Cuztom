import type { APIRoute } from "astro";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { mimeForName, uploadDir, validUploadName } from "../../lib/products";

export const prerender = false;

export const GET: APIRoute = async ({ params }) => {
	const name = params.name || "";
	if (!validUploadName(name)) return new Response("No encontrado", { status: 404 });
	const full = path.join(uploadDir(), name);
	if (!full.startsWith(uploadDir() + path.sep)) return new Response("No encontrado", { status: 404 });
	try {
		const data = await readFile(full);
		return new Response(data, {
			headers: {
				"Content-Type": mimeForName(name),
				"Cache-Control": "public, max-age=31536000, immutable",
				"X-Content-Type-Options": "nosniff"
			}
		});
	} catch {
		return new Response("No encontrado", { status: 404 });
	}
};
