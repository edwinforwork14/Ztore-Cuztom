export type Product = {
	id?: number;
	name: string;
	price: number;
	desc: string;
	img?: string | null; // frente
	backImg?: string | null;
	sideImgs?: string[];
};

export type Collection = {
	label: string;
	itemName: string;
	img: string;
	alt: string;
	emptyText: string;
	products: Product[];
};

export const DEFAULT_COLLECTIONS: Record<"shirts" | "monos", Collection> = {
	shirts: {
		label: "Nuestros Custom",
		itemName: "Camiseta",
		img: "/frente gris.png",
		alt: "Camiseta frente gris ZStore",
		emptyText: "Tu carrito está vacío. Elige una camiseta y realiza tu orden.",
		products: [
			{ name: "Sombra 01", price: 29.9, desc: "Camiseta negra de algodón pesado con estampado lateral." },
			{ name: "Hueso", price: 29.9, desc: "Base clara y suave, ideal para diseños minimalistas." },
			{ name: "Ceniza", price: 31.9, desc: "Gris medio con caída relajada y costuras reforzadas." },
			{ name: "Humo", price: 31.9, desc: "Tono oscuro lavado con un acabado urbano." },
			{ name: "Niebla", price: 33.9, desc: "Gris claro con impresión a contraste suave." },
			{ name: "Grafito", price: 33.9, desc: "Oscuro profundo con tacto mate y corte recto." },
			{ name: "Nube", price: 29.9, desc: "Blanco roto, ligero y fresco para todos los días." },
			{ name: "Arena", price: 32.9, desc: "Beige cálido con estampado en tono tierra." },
			{ name: "Asfalto", price: 34.9, desc: "Gris carbón resistente, hecho para durar." },
			{ name: "Noche", price: 34.9, desc: "Negro total con logo discreto en el pecho." }
		]
	},
	monos: {
		label: "Monos Custom",
		itemName: "Mono",
		img: "/mono custom.png",
		alt: "Mono custom ZStore",
		emptyText: "Tu carrito está vacío. Elige un mono y realiza tu orden.",
		products: [
			{ name: "Mono Sombra 01", price: 39.9, desc: "Mono de algodón pesado con estampado lateral." },
			{ name: "Mono Hueso", price: 39.9, desc: "Base clara y suave, ideal para diseños minimalistas." },
			{ name: "Mono Ceniza", price: 41.9, desc: "Gris medio con caída relajada y costuras reforzadas." },
			{ name: "Mono Humo", price: 41.9, desc: "Tono oscuro lavado con un acabado urbano." },
			{ name: "Mono Niebla", price: 43.9, desc: "Gris claro con impresión a contraste suave." },
			{ name: "Mono Grafito", price: 43.9, desc: "Oscuro profundo con tacto mate y corte recto." },
			{ name: "Mono Nube", price: 38.9, desc: "Blanco roto, ligero y fresco para todos los días." },
			{ name: "Mono Arena", price: 42.9, desc: "Beige cálido con estampado en tono tierra." },
			{ name: "Mono Asfalto", price: 44.9, desc: "Gris carbón resistente, hecho para durar." },
			{ name: "Mono Noche", price: 44.9, desc: "Negro total con logo discreto en el pecho." }
		]
	}
};

export function buildCollections(
	rows: { id: number; collection: string; name: string; price: string | number; description: string; image: string | null; backImage?: string | null; sideImages?: string[] }[]
): Record<"shirts" | "monos", Collection> {
	const out: Record<"shirts" | "monos", Collection> = {
		shirts: { ...DEFAULT_COLLECTIONS.shirts, products: [] },
		monos: { ...DEFAULT_COLLECTIONS.monos, products: [] }
	};
	for (const key of ["shirts", "monos"] as const) {
		out[key].products = rows
			.filter((r) => r.collection === key)
			.map((r) => ({
				id: r.id,
				name: r.name,
				price: Number(r.price),
				desc: r.description || "",
				img: r.image || null,
				backImg: r.backImage || null,
				sideImgs: r.sideImages || []
			}));
	}
	return out;
}
