import { ORDER_STATUS_LABELS, PAYMENT_LABELS, type OrderStatus, type PaymentState } from "./orders";

export const money = (value: number | string) =>
	"$" + Number(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const dateTimeFmt = new Intl.DateTimeFormat("es-VE", {
	day: "2-digit",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
	hour12: false
});

export const fmtDateTime = (value: string | Date) => {
	const d = new Date(value);
	return Number.isNaN(d.getTime()) ? "—" : dateTimeFmt.format(d);
};

const dayFmt = new Intl.DateTimeFormat("es-VE", { weekday: "short", day: "numeric" });
export const fmtDay = (isoDay: string) => {
	const d = new Date(isoDay + "T12:00:00");
	return Number.isNaN(d.getTime()) ? isoDay : dayFmt.format(d);
};

export const statusTone = (status: OrderStatus): string =>
	({
		pending: "amber",
		confirmed: "blue",
		production: "purple",
		ready: "blue",
		delivered: "mint",
		cancelled: "rose"
	})[status] || "muted";

export const payTone = (state: PaymentState): string => ({ unpaid: "rose", partial: "amber", paid: "mint" })[state] || "muted";

export const statusLabel = (status: OrderStatus) => ORDER_STATUS_LABELS[status] || status;
export const payLabel = (state: PaymentState) => PAYMENT_LABELS[state] || state;

export const collectionLabel = (key: string) => (key === "monos" ? "Mono" : "Camiseta");
