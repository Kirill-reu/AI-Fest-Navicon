import { useMemo, useState } from "react";
import { AlertCircle, Check, Search, X } from "lucide-react";
import type { OrderDTO, OrderStatus } from "@contracts/types";
import { money } from "@/lib/format";
import { cn } from "@/lib/utils";
import { StatusBadge } from "./StatusBadge";

type Filter = "all" | OrderStatus;

const filters: { value: Filter; label: string }[] = [
  { value: "all", label: "Все" },
  { value: "needs_attention", label: "Внимание" },
  { value: "ready", label: "Готовы" },
  { value: "confirmed", label: "Приняты" },
  { value: "cancelled", label: "Отменены" },
];

export function OrderList({ orders, selectedId, onSelect }: { orders: OrderDTO[]; selectedId: number | null; onSelect: (id: number) => void }) {
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const visible = useMemo(() => orders.filter((order) => {
    const matchesFilter = filter === "all" || order.status === filter;
    const haystack = `${order.current.orderNumber} ${order.current.clientName} ${order.current.items.map((item) => item.rawDescription).join(" ")}`.toLowerCase();
    return matchesFilter && haystack.includes(query.toLowerCase().trim());
  }), [orders, filter, query]);

  return (
    <aside className="flex min-h-0 w-full min-w-0 flex-col border-r border-border bg-card lg:h-full">
      <div className="border-b border-border p-4">
        <div className="mb-3 flex items-center justify-between">
          <span className="section-label">Список заказов</span>
          <span className="font-mono text-xs text-muted-foreground">{visible.length}</span>
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Заказ, клиент или товар"
            aria-label="Поиск заказов"
            className="h-10 w-full rounded-lg border border-input bg-background/70 pl-9 pr-3 text-sm outline-none transition-all placeholder:text-muted-foreground/80 focus-visible:border-ring focus-visible:bg-card focus-visible:ring-2 focus-visible:ring-ring/20"
          />
        </div>
        <div className="mt-3 flex gap-1 overflow-x-auto pb-1" role="group" aria-label="Фильтр заказов">
          {filters.map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => setFilter(item.value)}
              aria-pressed={filter === item.value}
              className={cn(
                "min-h-8 shrink-0 rounded-md px-2.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                filter === item.value ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>
      <div className="max-h-96 overflow-y-auto p-2.5 lg:max-h-none lg:flex-1">
        {visible.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm leading-6 text-muted-foreground">Заказы не найдены.<br />Измените поиск или фильтр.</div>
        ) : visible.map((order) => {
          const blockers = order.current.issues.filter((item) => item.severity === "blocker").length;
          return (
            <button
              type="button"
              key={order.id}
              onClick={() => onSelect(order.id)}
              aria-current={selectedId === order.id ? "true" : undefined}
              className={cn(
                "mb-1.5 grid w-full gap-2 rounded-lg border px-3 py-3 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                selectedId === order.id ? "border-primary/20 bg-accent/70 shadow-xs" : "border-transparent hover:border-border hover:bg-background",
              )}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="font-mono text-sm font-semibold tracking-tight text-primary">{order.current.orderNumber}</span>
                <span className="flex items-center gap-1.5">
                  {order.status === "needs_attention" && <AlertCircle className="size-4 text-[oklch(0.62_0.13_60)]" />}
                  {order.status === "ready" && <Check className="size-4 text-primary" />}
                  {order.status === "cancelled" && <X className="size-4 text-muted-foreground" />}
                  <StatusBadge status={order.status} short />
                </span>
              </span>
              <span className="truncate text-sm font-medium text-foreground/80">{order.current.clientName}</span>
              <span className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>v{order.version} · {order.sourceEmailIds.length} писем</span>
                <span className="font-mono font-medium text-foreground/75">{money(order.current.total)}</span>
              </span>
              {blockers > 0 && order.status !== "cancelled" && <span className="text-xs text-[oklch(0.48_0.1_60)]">{blockers} {blockers === 1 ? "замечание" : "замечания"}</span>}
            </button>
          );
        })}
      </div>
    </aside>
  );
}
