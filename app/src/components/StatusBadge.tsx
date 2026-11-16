import type { OrderStatus } from "@contracts/types";
import { statusMeta } from "@/lib/format";
import { cn } from "@/lib/utils";

export function StatusBadge({ status, short = false }: { status: OrderStatus; short?: boolean }) {
  const meta = statusMeta[status];
  return (
    <span className={cn("inline-flex min-h-6 items-center rounded-full px-2.5 py-1 text-xs font-medium leading-none", meta.className)}>
      {short ? meta.short : meta.label}
    </span>
  );
}
