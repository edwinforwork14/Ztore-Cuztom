import { randomBytes } from "node:crypto";
import { ensureSchema, getPool } from "./db";

export const ORDER_STATUSES = ["pending", "confirmed", "production", "ready", "delivered", "cancelled"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
	pending: "Pendiente",
	confirmed: "Confirmado",
	production: "En producción",
	ready: "Listo",
	delivered: "Entregado",
	cancelled: "Cancelado"
};

export type PaymentState = "unpaid" | "partial" | "paid";
export const PAYMENT_LABELS: Record<PaymentState, string> = {
	unpaid: "Sin pagar",
	partial: "Abono parcial",
	paid: "Pagado"
};

export type OrderItemRow = {
	id: number;
	product_id: number | null;
	name: string;
	collection: string;
	price: string;
	qty: number;
};

export type OrderRow = {
	id: number;
	code: string;
	customer_name: string;
	customer_phone: string;
	customer_email: string;
	delivery: string;
	note: string;
	status: OrderStatus;
	total: string;
	created_at: string | Date;
	updated_at: string | Date;
	items: OrderItemRow[];
	paid: number;
	remaining: number;
	payment_state: PaymentState;
};

export type MovementRow = {
	id: number;
	kind: "income" | "expense";
	amount: number;
	method: string;
	note: string;
	created_at: string | Date;
	order_id: number | null;
	order_code: string | null;
	customer_name: string | null;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

function paymentState(total: number, paid: number): PaymentState {
	if (paid <= 0) return "unpaid";
	if (paid + 0.005 >= total) return "paid";
	return "partial";
}

function clean(value: unknown, max: number): string {
	return String(value ?? "").trim().slice(0, max);
}

function orderCode(): string {
	const d = new Date();
	const stamp =
		String(d.getFullYear()).slice(2) +
		String(d.getMonth() + 1).padStart(2, "0") +
		String(d.getDate()).padStart(2, "0");
	return "ZS-" + stamp + "-" + randomBytes(2).toString("hex").toUpperCase();
}

export async function createOrder(input: {
	customer_name?: unknown;
	customer_phone?: unknown;
	customer_email?: unknown;
	delivery?: unknown;
	note?: unknown;
	items?: unknown;
}): Promise<{ ok: true; code: string; total: number; id: number } | { ok: false; error: string }> {
	const name = clean(input.customer_name, 200);
	if (name.length < 2 || name.length > 80) return { ok: false, error: "Escribe tu nombre completo." };
	const phone = clean(input.customer_phone, 100);
	if (!/^[0-9+\-\s().]{6,30}$/.test(phone)) return { ok: false, error: "Escribe un teléfono válido." };
	const email = clean(input.customer_email, 300);
	if (email && (email.length > 120 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
		return { ok: false, error: "El correo no es válido." };
	}
	const delivery = clean(input.delivery, 400);
	if (delivery.length > 300) return { ok: false, error: "La dirección es demasiado larga." };
	const note = clean(input.note, 500);
	if (note.length > 400) return { ok: false, error: "La nota es demasiado larga." };

	if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 30) {
		return { ok: false, error: "Tu carrito está vacío." };
	}
	const wanted = new Map<number, number>();
	for (const raw of input.items) {
		if (!raw || typeof raw !== "object") return { ok: false, error: "Hay un producto inválido en el carrito." };
		const item = raw as { id?: unknown; qty?: unknown };
		const id = Number(item.id);
		const qty = Number(item.qty);
		if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Hay un producto inválido en el carrito." };
		if (!Number.isInteger(qty) || qty < 1 || qty > 99) return { ok: false, error: "La cantidad no es válida." };
		wanted.set(id, Math.min(99, (wanted.get(id) || 0) + qty));
	}

	try {
		await ensureSchema();
		const ids = [...wanted.keys()];
		const products = await getPool().query(
			"SELECT id, collection, name, price FROM products WHERE id = ANY($1::int[])",
			[ids]
		);
		if (products.rows.length !== ids.length) {
			return { ok: false, error: "Un producto de tu carrito ya no está disponible." };
		}
		let total = 0;
		const lines = products.rows.map((p) => {
			const qty = wanted.get(p.id) || 1;
			const price = Number(p.price);
			total += price * qty;
			return { product_id: p.id as number, name: p.name as string, collection: p.collection as string, price, qty };
		});
		total = round2(total);

		const client = await getPool().connect();
		try {
			await client.query("BEGIN");
			let orderId = 0;
			let code = "";
			for (let attempt = 0; attempt < 6; attempt++) {
				code = orderCode();
				try {
					const ins = await client.query(
						`INSERT INTO orders (code, customer_name, customer_phone, customer_email, delivery, note, total)
						 VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
						[code, name, phone, email, delivery, note, total]
					);
					orderId = ins.rows[0].id;
					break;
				} catch (err: unknown) {
					if ((err as { code?: string }).code === "23505") continue;
					throw err;
				}
			}
			if (!orderId) throw new Error("No se pudo generar el código del pedido.");
			for (const line of lines) {
				await client.query(
					"INSERT INTO order_items (order_id, product_id, name, collection, price, qty) VALUES ($1, $2, $3, $4, $5, $6)",
					[orderId, line.product_id, line.name, line.collection, line.price, line.qty]
				);
			}
			await client.query("COMMIT");
			return { ok: true, code, total, id: orderId };
		} catch (err) {
			await client.query("ROLLBACK");
			throw err;
		} finally {
			client.release();
		}
	} catch {
		return { ok: false, error: "No se pudo registrar el pedido. Intenta de nuevo." };
	}
}

export async function listOrders(limit = 200): Promise<OrderRow[]> {
	await ensureSchema();
	const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
	const res = await getPool().query(
		`SELECT o.id, o.code, o.customer_name, o.customer_phone, o.customer_email, o.delivery, o.note,
		        o.status, o.total, o.created_at, o.updated_at,
		        COALESCE((SELECT SUM(m.amount) FROM movements m WHERE m.order_id = o.id AND m.kind = 'income'), 0)::float8 AS paid
		 FROM orders o
		 ORDER BY o.created_at DESC, o.id DESC
		 LIMIT $1`,
		[safeLimit]
	);
	if (res.rows.length === 0) return [];
	const ids = res.rows.map((r) => r.id);
	const itemsRes = await getPool().query(
		"SELECT id, order_id, product_id, name, collection, price, qty FROM order_items WHERE order_id = ANY($1::int[]) ORDER BY id ASC",
		[ids]
	);
	const byOrder = new Map<number, OrderItemRow[]>();
	for (const item of itemsRes.rows) {
		const list = byOrder.get(item.order_id) || [];
		list.push(item);
		byOrder.set(item.order_id, list);
	}
	return res.rows.map((r) => {
		const total = Number(r.total);
		const paid = round2(Number(r.paid));
		return {
			...r,
			status: r.status as OrderStatus,
			total: r.total,
			items: byOrder.get(r.id) || [],
			paid,
			remaining: round2(Math.max(total - paid, 0)),
			payment_state: paymentState(total, paid)
		};
	});
}

export async function countOpenOrders(): Promise<number> {
	try {
		await ensureSchema();
		const res = await getPool().query(
			"SELECT COUNT(*)::int AS n FROM orders WHERE status NOT IN ('delivered', 'cancelled')"
		);
		return Number(res.rows[0]?.n || 0);
	} catch {
		return 0;
	}
}

export async function updateOrderStatus(id: number, status: string): Promise<boolean> {
	if (!Number.isInteger(id) || id <= 0) return false;
	if (!ORDER_STATUSES.includes(status as OrderStatus)) return false;
	try {
		await ensureSchema();
		const res = await getPool().query("UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2", [status, id]);
		return (res.rowCount || 0) > 0;
	} catch {
		return false;
	}
}

export async function addPayment(input: {
	orderId: number;
	amount: unknown;
	method?: unknown;
	note?: unknown;
}): Promise<{ ok: true } | { ok: false; error: string }> {
	const { orderId } = input;
	if (!Number.isInteger(orderId) || orderId <= 0) return { ok: false, error: "Pedido no válido." };
	const amount = round2(Number(String(input.amount ?? "").replace(",", ".")));
	if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) return { ok: false, error: "Monto no válido." };
	const method = clean(input.method, 40);
	const note = clean(input.note, 200);
	try {
		await ensureSchema();
		const client = await getPool().connect();
		try {
			await client.query("BEGIN");
			const orderRes = await client.query("SELECT total FROM orders WHERE id = $1 FOR UPDATE", [orderId]);
			if (orderRes.rows.length === 0) {
				await client.query("ROLLBACK");
				return { ok: false, error: "El pedido no existe." };
			}
			const total = Number(orderRes.rows[0].total);
			const paidRes = await client.query(
				"SELECT COALESCE(SUM(amount), 0)::float8 AS paid FROM movements WHERE order_id = $1 AND kind = 'income'",
				[orderId]
			);
			const paid = Number(paidRes.rows[0].paid);
			if (amount > round2(total - paid) + 0.005) {
				await client.query("ROLLBACK");
				return { ok: false, error: "El monto supera lo que falta por pagar." };
			}
			await client.query(
				"INSERT INTO movements (order_id, kind, amount, method, note) VALUES ($1, 'income', $2, $3, $4)",
				[orderId, amount, method, note]
			);
			await client.query("COMMIT");
			return { ok: true };
		} catch (err) {
			await client.query("ROLLBACK");
			throw err;
		} finally {
			client.release();
		}
	} catch {
		return { ok: false, error: "No se pudo registrar el pago." };
	}
}

export async function listMovements(limit = 300): Promise<MovementRow[]> {
	await ensureSchema();
	const safeLimit = Math.max(1, Math.min(500, Math.floor(limit)));
	const res = await getPool().query(
		`SELECT m.id, m.kind, m.amount::float8 AS amount, m.method, m.note, m.created_at, m.order_id,
		        o.code AS order_code, o.customer_name
		 FROM movements m LEFT JOIN orders o ON o.id = m.order_id
		 ORDER BY m.created_at DESC, m.id DESC
		 LIMIT $1`,
		[safeLimit]
	);
	return res.rows;
}

export async function addManualMovement(input: {
	kind?: unknown;
	amount?: unknown;
	method?: unknown;
	note?: unknown;
}): Promise<{ ok: true } | { ok: false; error: string }> {
	const kind = String(input.kind || "");
	if (kind !== "income" && kind !== "expense") return { ok: false, error: "Tipo no válido." };
	const amount = round2(Number(String(input.amount ?? "").replace(",", ".")));
	if (!Number.isFinite(amount) || amount <= 0 || amount > 10000000) return { ok: false, error: "Monto no válido." };
	const method = clean(input.method, 40);
	const note = clean(input.note, 200);
	if (!method && !note) return { ok: false, error: "Escribe una descripción o un método." };
	try {
		await ensureSchema();
		await getPool().query("INSERT INTO movements (kind, amount, method, note) VALUES ($1, $2, $3, $4)", [
			kind,
			amount,
			method,
			note
		]);
		return { ok: true };
	} catch {
		return { ok: false, error: "No se pudo guardar el movimiento." };
	}
}

export async function deleteMovement(id: number): Promise<boolean> {
	if (!Number.isInteger(id) || id <= 0) return false;
	try {
		await ensureSchema();
		const res = await getPool().query("DELETE FROM movements WHERE id = $1", [id]);
		return (res.rowCount || 0) > 0;
	} catch {
		return false;
	}
}

export type AccountingSummary = {
	ordersTotal: number;
	ordersOpen: number;
	ordersDelivered: number;
	ordersCancelled: number;
	salesTotal: number;
	salesDelivered: number;
	receivable: number;
	paidCount: number;
	partialCount: number;
	unpaidCount: number;
	incomeTotal: number;
	expenseTotal: number;
	incomeOrders: number;
	incomeOther: number;
	balance: number;
	daily: { day: string; income: number; expense: number }[];
};

export async function getAccountingSummary(): Promise<AccountingSummary> {
	await ensureSchema();
	const pool = getPool();
	const [ordersAgg, states, movAgg, daily] = await Promise.all([
		pool.query(
			`SELECT o.id, o.status, o.total::float8 AS total,
			        COALESCE(p.paid, 0)::float8 AS paid
			 FROM orders o
			 LEFT JOIN (SELECT order_id, SUM(amount) AS paid FROM movements WHERE kind = 'income' GROUP BY order_id) p
			   ON p.order_id = o.id`
		),
		pool.query(
			`SELECT
			   COUNT(*) FILTER (WHERE s.paid >= s.total)::int AS paid_count,
			   COUNT(*) FILTER (WHERE s.paid > 0 AND s.paid < s.total)::int AS partial_count,
			   COUNT(*) FILTER (WHERE s.paid <= 0)::int AS unpaid_count
			 FROM (
			   SELECT o.id, o.total, COALESCE(SUM(m.amount), 0) AS paid
			   FROM orders o
			   LEFT JOIN movements m ON m.order_id = o.id AND m.kind = 'income'
			   WHERE o.status <> 'cancelled'
			   GROUP BY o.id, o.total
			 ) s`
		),
		pool.query(
			`SELECT
			   COALESCE(SUM(amount) FILTER (WHERE kind = 'income'), 0)::float8 AS income_total,
			   COALESCE(SUM(amount) FILTER (WHERE kind = 'expense'), 0)::float8 AS expense_total,
			   COALESCE(SUM(amount) FILTER (WHERE kind = 'income' AND order_id IS NOT NULL), 0)::float8 AS income_orders,
			   COALESCE(SUM(amount) FILTER (WHERE kind = 'income' AND order_id IS NULL), 0)::float8 AS income_other
			 FROM movements`
		),
		pool.query(
			`SELECT to_char(d.day, 'YYYY-MM-DD') AS day,
			        COALESCE(SUM(m.amount) FILTER (WHERE m.kind = 'income'), 0)::float8 AS income,
			        COALESCE(SUM(m.amount) FILTER (WHERE m.kind = 'expense'), 0)::float8 AS expense
			 FROM generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, INTERVAL '1 day') AS d(day)
			 LEFT JOIN movements m ON m.created_at >= d.day AND m.created_at < d.day + INTERVAL '1 day'
			 GROUP BY d.day ORDER BY d.day`
		)
	]);

	let salesTotal = 0;
	let ordersOpen = 0;
	let ordersDelivered = 0;
	let ordersCancelled = 0;
	let receivable = 0;
	for (const row of ordersAgg.rows) {
		const total = Number(row.total);
		const paid = Number(row.paid);
		if (row.status === "cancelled") {
			ordersCancelled += 1;
			continue;
		}
		salesTotal += total;
		if (row.status === "delivered") ordersDelivered += 1;
		else ordersOpen += 1;
		receivable += Math.max(total - paid, 0);
	}
	const m = movAgg.rows[0] || {};
	const incomeTotal = Number(m.income_total || 0);
	const expenseTotal = Number(m.expense_total || 0);

	return {
		ordersTotal: ordersAgg.rows.length,
		ordersOpen,
		ordersDelivered,
		ordersCancelled,
		salesTotal: round2(salesTotal),
		salesDelivered: orderSalesDelivered(ordersAgg.rows),
		receivable: round2(receivable),
		paidCount: Number(states.rows[0]?.paid_count || 0),
		partialCount: Number(states.rows[0]?.partial_count || 0),
		unpaidCount: Number(states.rows[0]?.unpaid_count || 0),
		incomeTotal: round2(incomeTotal),
		expenseTotal: round2(expenseTotal),
		incomeOrders: round2(Number(m.income_orders || 0)),
		incomeOther: round2(Number(m.income_other || 0)),
		balance: round2(incomeTotal - expenseTotal),
		daily: daily.rows.map((r) => ({ day: r.day, income: Number(r.income), expense: Number(r.expense) }))
	};
}

function orderSalesDelivered(rows: { status: string; total: number }[]): number {
	let sum = 0;
	for (const row of rows) {
		if (row.status === "delivered") sum += Number(row.total);
	}
	return round2(sum);
}
