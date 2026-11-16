import { useState } from "react";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  FileCheck2,
  Inbox,
  LoaderCircle,
  Mail,
  MailOpen,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import type { OrderDTO } from "@contracts/types";
import { trpc } from "@/providers/trpc";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { NewEmailDialog } from "@/components/NewEmailDialog";
import { OrderDetail } from "@/components/OrderDetail";
import { OrderList } from "@/components/OrderList";
import { ReferenceView } from "@/components/ReferenceView";
import { MailView } from "@/components/MailView";
import { SourcePanel } from "@/components/SourcePanel";

type View = "workspace" | "references" | "mail";

const navigation: { id: View; label: string; icon: typeof Inbox }[] = [
  { id: "workspace", label: "Заказы", icon: Inbox },
  { id: "mail", label: "Почта", icon: Mail },
  { id: "references", label: "Справочники", icon: BookOpen },
];

const pageTitles: Record<View, { eyebrow: string; title: string }> = {
  workspace: { eyebrow: "Рабочее пространство", title: "Заказы клиентов" },
  mail: { eyebrow: "Автоматизация", title: "Почтовый агент" },
  references: { eyebrow: "Настройки компании", title: "Справочники" },
};

function Brand() {
  return (
    <div className="flex items-center gap-3">
      <div className="relative text-primary">
        <FileCheck2 className="size-7" strokeWidth={1.8} />
        <span className="absolute -right-1 -top-0.5 size-2 rounded-full border-2 border-card bg-[oklch(0.68_0.12_155)]" />
      </div>
      <div>
        <div className="text-[17px] font-semibold leading-5 tracking-[-0.025em]">OrderPilot</div>
        <div className="mt-0.5 text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">Офис-маркет</div>
      </div>
    </div>
  );
}

export default function Home() {
  const workspace = trpc.orders.workspace.useQuery(undefined, { refetchOnWindowFocus: false });
  const [view, setView] = useState<View>("workspace");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [newEmailOpen, setNewEmailOpen] = useState(false);
  const data = workspace.data;
  const effectiveSelectedId = data?.orders.some((order) => order.id === selectedId)
    ? selectedId
    : data?.orders[0]?.id ?? null;
  const selected: OrderDTO | null = data?.orders.find((order) => order.id === effectiveSelectedId) ?? null;

  const stats = [
    { label: "Писем обработано", value: data?.stats.emails, icon: MailOpen, note: "вся переписка" },
    { label: "Заказов в работе", value: data?.stats.orders, icon: Inbox, note: "актуальные версии" },
    { label: "Требуют внимания", value: data?.stats.attention, icon: AlertCircle, note: "нужен менеджер" },
    { label: "Готовы / приняты", value: data ? data.stats.ready + data.stats.confirmed : undefined, icon: CheckCircle2, note: "проверки пройдены" },
  ];

  return (
    <div className="min-h-dvh bg-background text-foreground">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[232px] flex-col border-r border-border bg-card lg:flex">
        <div className="flex h-[81px] items-center border-b border-border px-6"><Brand /></div>
        <div className="px-4 pb-4 pt-7">
          <div className="section-label px-3">Управление</div>
          <nav className="mt-3 grid gap-1" aria-label="Основная навигация">
            {navigation.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  aria-current={view === item.id ? "page" : undefined}
                  className={cn(
                    "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    view === item.id ? "bg-accent text-primary shadow-xs" : "text-muted-foreground hover:bg-background hover:text-foreground",
                  )}
                >
                  <Icon className="size-[18px]" strokeWidth={1.8} />{item.label}
                  {view === item.id && <span className="ml-auto size-1.5 rounded-full bg-primary" />}
                </button>
              );
            })}
          </nav>
        </div>
        <div className="mt-auto border-t border-border p-6">
          <ShieldCheck className="size-5 text-primary" strokeWidth={1.8} />
          <p className="mt-3 text-sm font-semibold">Решение за менеджером</p>
          <p className="mt-1.5 text-xs leading-5 text-muted-foreground">ИИ готовит черновик и проводит 7 проверок. Подтверждение остаётся ручным.</p>
        </div>
      </aside>

      <div className="min-w-0 lg:pl-[232px]">
        <header className="border-b border-border bg-card">
          <div className="flex min-h-[80px] items-center justify-between gap-3 px-4 py-3 sm:px-6 xl:px-8">
            <div className="lg:hidden"><Brand /></div>
            <div className="hidden lg:block">
              <div className="section-label">{pageTitles[view].eyebrow}</div>
              <div className="mt-1 text-[22px] font-semibold tracking-[-0.03em]">{pageTitles[view].title}</div>
            </div>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="icon" onClick={() => workspace.refetch()} disabled={workspace.isFetching} aria-label="Обновить данные" className="text-muted-foreground">
                <RefreshCw className={workspace.isFetching ? "animate-spin" : ""} />
              </Button>
              <Button onClick={() => setNewEmailOpen(true)} className="min-h-10 px-3 sm:px-4"><Plus /><span className="hidden min-[390px]:inline">Новое письмо</span></Button>
            </div>
          </div>
          <nav className="grid grid-cols-3 gap-1 border-t border-border px-3 py-2 lg:hidden" aria-label="Основная навигация">
            {navigation.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setView(item.id)}
                  aria-current={view === item.id ? "page" : undefined}
                  className={cn(
                    "flex min-h-10 items-center justify-center gap-1.5 rounded-lg px-1 text-[13px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    view === item.id ? "bg-accent text-primary" : "text-muted-foreground hover:bg-background hover:text-foreground",
                  )}
                >
                  <Icon className="size-4" />{item.label}
                </button>
              );
            })}
          </nav>
        </header>

        {view === "references" ? <ReferenceView /> : view === "mail" ? (
          <MailView onOpenOrder={(orderId) => { setSelectedId(orderId); setView("workspace"); }} />
        ) : (
          <>
            <div className="px-4 pt-5 sm:px-6 sm:pt-6 xl:px-8">
              <div className="mb-4 lg:hidden">
                <div className="section-label">Рабочее пространство</div>
                <h1 className="mt-1 text-2xl font-semibold tracking-[-0.03em]">Заказы клиентов</h1>
              </div>
              <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
                {stats.map((item) => {
                  const Icon = item.icon;
                  return (
                    <article key={item.label} className="app-card min-w-0 px-4 py-4 sm:px-5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-xs font-medium leading-5 text-muted-foreground">{item.label}</div>
                        <Icon className={cn("size-[18px] shrink-0", item.label === "Требуют внимания" ? "text-[oklch(0.62_0.13_60)]" : "text-primary")} strokeWidth={1.7} />
                      </div>
                      <div className="mt-2 font-mono text-[26px] font-semibold leading-8 tracking-[-0.04em]">{item.value ?? "—"}</div>
                      <div className="mt-1 hidden text-[11px] text-muted-foreground sm:block">{item.note}</div>
                    </article>
                  );
                })}
              </div>
            </div>

            {workspace.isLoading ? (
              <div className="flex min-h-[55dvh] items-center justify-center gap-3 text-sm text-muted-foreground"><LoaderCircle className="animate-spin" />Загружаем переписку и актуальные версии…</div>
            ) : workspace.error ? (
              <div className="mx-auto max-w-lg px-5 py-20 text-center">
                <h2 className="text-xl font-semibold">Не удалось загрузить рабочее место</h2>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">{workspace.error.message}</p>
                <Button className="mt-5" onClick={() => workspace.refetch()}>Повторить загрузку</Button>
              </div>
            ) : data?.orders.length === 0 ? (
              <div className="mx-auto max-w-lg px-5 py-20 text-center"><h2 className="text-xl font-semibold">Пока нет заказов</h2><p className="mt-3 text-sm text-muted-foreground">Добавьте первое письмо клиента.</p><Button className="mt-5" onClick={() => setNewEmailOpen(true)}><Plus />Новое письмо</Button></div>
            ) : (
              <div className="px-4 pb-5 pt-4 sm:px-6 sm:pb-6 xl:px-8">
                <main className="app-card grid min-h-[70dvh] min-w-0 overflow-hidden xl:h-[calc(100dvh-247px)] xl:min-h-[600px] xl:grid-cols-[290px_minmax(0,1fr)_320px]">
                  {data && <OrderList orders={data.orders} selectedId={effectiveSelectedId} onSelect={setSelectedId} />}
                  {selected && <OrderDetail key={`detail-${selected.id}-${selected.updatedAt}`} order={selected} />}
                  {selected && data && <SourcePanel key={`source-${selected.id}`} order={selected} emails={data.emails} />}
                </main>
              </div>
            )}
          </>
        )}
      </div>

      <NewEmailDialog open={newEmailOpen} onOpenChange={setNewEmailOpen} orders={data?.orders ?? []} onProcessed={(order) => { setView("workspace"); setSelectedId(order.id); }} />
    </div>
  );
}
