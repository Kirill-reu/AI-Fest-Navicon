import type { OrderStatus } from "@contracts/types";

export function money(value: number | null) {
  if (value === null) return "—";
  return `${new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value)} ₽`;
}

export function quantity(value: number | null) {
  if (value === null) return "—";
  return new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 2 }).format(value);
}

export function dateRu(value: string | null) {
  if (!value) return "Не указана";
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}.${month}.${year}`;
}

export function dateTimeRu(value: string) {
  return `${dateRu(value)} · ${value.slice(11, 16) || ""}`.trim();
}

export const statusMeta: Record<OrderStatus, { label: string; short: string; className: string }> = {
  needs_attention: { label: "Требует внимания", short: "Внимание", className: "bg-[oklch(0.94_0.055_75)] text-[oklch(0.43_0.1_60)]" },
  ready: { label: "Готов к подтверждению", short: "Готов", className: "bg-[oklch(0.92_0.035_190)] text-[oklch(0.4_0.07_210)]" },
  confirmed: { label: "Подтверждён", short: "Подтверждён", className: "bg-[oklch(0.93_0.045_155)] text-[oklch(0.4_0.1_155)]" },
  cancelled: { label: "Отменён", short: "Отменён", className: "bg-[oklch(0.93_0.008_240)] text-[oklch(0.46_0.015_240)]" },
};
