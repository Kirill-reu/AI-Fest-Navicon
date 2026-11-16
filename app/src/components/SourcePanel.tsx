import { useMemo, useState } from "react";
import { History, Mail } from "lucide-react";
import type { EmailDTO, OrderDTO } from "@contracts/types";
import { dateTimeRu } from "@/lib/format";
import { cn } from "@/lib/utils";

function HighlightedText({ text, terms }: { text: string; terms: string[] }) {
  const clean = [...new Set(terms.filter((term) => term && term.length > 2))].sort((a, b) => b.length - a.length);
  if (clean.length === 0) return <>{text}</>;
  const escaped = clean.map((term) => term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const regex = new RegExp(`(${escaped.join("|")})`, "gi");
  const lookup = new Set(clean.map((term) => term.toLowerCase()));
  return <>{text.split(regex).map((part, index) => lookup.has(part.toLowerCase())
    ? <mark key={index} className="rounded bg-accent px-1 py-0.5 text-inherit box-decoration-clone">{part}</mark>
    : part)}</>;
}

export function SourcePanel({ order, emails }: { order: OrderDTO; emails: EmailDTO[] }) {
  const sources = useMemo(() => emails.filter((email) => order.sourceEmailIds.includes(email.externalId)).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)), [emails, order.sourceEmailIds]);
  const [activeId, setActiveId] = useState<string | null>(sources.at(-1)?.externalId ?? null);
  const active = sources.find((email) => email.externalId === activeId) ?? sources.at(-1);
  const terms = active ? [
    ...order.current.items.map((item) => item.rawDescription),
    order.current.addressText ?? "",
    order.current.customerOrderNumber ?? "",
  ] : [];

  return (
    <aside className="min-w-0 border-l border-border bg-background/60 lg:h-full lg:overflow-y-auto">
      <div className="border-b border-border px-4 py-5">
        <div className="flex items-center gap-2 text-sm font-semibold"><History className="size-4 text-primary" />Цепочка заказа</div>
        <p className="mt-1.5 text-xs leading-5 text-muted-foreground">Каждое письмо создаёт новую версию, не перезаписывая историю.</p>
        <div className="mt-4 grid gap-1.5">
          {[...order.history].reverse().map((entry, index) => {
            const sourceExists = sources.some((email) => email.externalId === entry.emailExternalId);
            const content = (
              <>
                <span className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-medium text-primary">v{entry.version} · {entry.emailExternalId}</span>
                  <span className="text-[11px] text-muted-foreground">{entry.receivedAt.slice(11, 16)}</span>
                </span>
                <span className="mt-1 block text-xs leading-5 text-muted-foreground">{entry.summary}</span>
              </>
            );
            return sourceExists ? (
              <button key={`${entry.version}-${index}`} type="button" onClick={() => setActiveId(entry.emailExternalId)} className={cn("rounded-lg border border-transparent px-3 py-2.5 text-left transition-all hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", active?.externalId === entry.emailExternalId && "border-border bg-card shadow-xs")}>{content}</button>
            ) : (
              <div key={`${entry.version}-${index}`} className="px-3 py-2.5">{content}</div>
            );
          })}
        </div>
      </div>

      {active ? (
        <div className="p-4">
          <div className="rounded-xl border border-border bg-card p-4 shadow-xs">
            <div className="flex items-center gap-2 text-sm font-semibold"><Mail className="size-4 text-primary" />Исходное письмо</div>
            <div className="mt-4 font-mono text-xs text-primary">{active.externalId}</div>
            <h3 className="mt-2 text-sm font-semibold leading-5">{active.subject}</h3>
            <dl className="mt-3 grid gap-1 text-xs leading-5 text-muted-foreground">
              <div><dt className="inline">От: </dt><dd className="inline break-all">{active.sender}</dd></div>
              <div><dt className="inline">Получено: </dt><dd className="inline">{dateTimeRu(active.receivedAt)}</dd></div>
            </dl>
            <p className="mt-4 whitespace-pre-wrap border-t border-border pt-4 text-sm leading-6 text-foreground/80">
              <HighlightedText text={active.body} terms={terms} />
            </p>
          </div>
          <div className="mt-3 px-1 text-xs leading-5 text-muted-foreground">Подсвечены данные, которые агент использовал в актуальном черновике.</div>
        </div>
      ) : (
        <div className="p-6 text-sm leading-6 text-muted-foreground">Этот заказ был принят ранее. Новые письма появятся здесь автоматически.</div>
      )}
    </aside>
  );
}
