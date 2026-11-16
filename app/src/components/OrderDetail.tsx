import { useState } from "react";
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  Clipboard,
  Download,
  FilePenLine,
  Info,
  LoaderCircle,
  MailQuestion,
  Plus,
  Save,
  Trash2,
  X,
} from "lucide-react";
import type { Client, EditableOrderInput, OrderDTO, OrderItem, Product } from "@contracts/types";
import { trpc } from "@/providers/trpc";
import { dateRu, money, quantity } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { StatusBadge } from "./StatusBadge";

function toDraft(order: OrderDTO): EditableOrderInput {
  const data = order.current;
  return {
    clientCode: data.clientCode,
    senderVerified: data.senderVerified,
    orderNumber: data.orderNumber,
    customerOrderNumber: data.customerOrderNumber,
    items: data.items.map((item) => ({
      rawDescription: item.rawDescription,
      productCode: item.productCode,
      candidateProductCodes: item.candidateProductCodes,
      quantity: item.quantity,
      unit: item.unit,
      note: item.note,
    })),
    addressType: data.addressType,
    addressText: data.addressText,
    addressApproved: data.addressApproved,
    deliveryDate: data.deliveryDate,
  };
}

function resolvedAddress(order: OrderDTO, clients: Client[]) {
  const data = order.current;
  if (data.addressType === "contract") return clients.find((client) => client.code === data.clientCode)?.address ?? "Договорной адрес недоступен";
  return data.addressText ?? "Не указан";
}

function downloadCsv(order: OrderDTO, products: Product[], clients: Client[]) {
  const rows: (string | number)[][] = [
    ["Номер заказа", order.current.orderNumber],
    ["Клиент", order.current.clientName],
    ["Версия", order.version],
    ["Дата доставки", order.current.deliveryDate ?? ""],
    ["Адрес", resolvedAddress(order, clients)],
    [],
    ["Код", "Товар", "Количество (базовые единицы)", "Цена", "Сумма"],
    ...order.current.items.map((item) => {
      const product = products.find((p) => p.code === item.productCode);
      const price = item.unitPrice ?? product?.price;
      return [item.productCode ?? "", item.productName ?? product?.name ?? item.rawDescription, item.baseQuantity ?? "", price ?? "", item.baseQuantity !== null && price !== undefined ? item.baseQuantity * price : ""];
    }),
    [],
    ["Сумма до скидки", order.current.subtotal ?? ""],
    ["Скидка, %", order.current.discountPercent],
    ["Итого после скидки", order.current.total ?? ""],
  ];
  const csv = `\uFEFF${rows.map((row) => row.map((cell) => `"${String(cell).replaceAll('"', '""')}"`).join(";")).join("\r\n")}`;
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `Заказ_${order.current.orderNumber}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

export function OrderDetail({ order }: { order: OrderDTO }) {
  const utils = trpc.useUtils();
  const references = trpc.orders.references.useQuery();
  const products = references.data?.products ?? [];
  const clients = references.data?.clients ?? [];
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<EditableOrderInput>(() => toDraft(order));
  const [message, setMessage] = useState("");
  const [clarifyOpen, setClarifyOpen] = useState(false);
  const [copied, setCopied] = useState(false);

  const update = trpc.orders.update.useMutation({
    onSuccess: async () => {
      await utils.orders.workspace.invalidate();
      setEditing(false);
      setMessage("Изменения сохранены, проверки выполнены повторно.");
    },
    onError: (error) => setMessage(error.message),
  });
  const confirm = trpc.orders.confirm.useMutation({
    onSuccess: async () => {
      await utils.orders.workspace.invalidate();
      setMessage("Заказ подтверждён. Теперь его можно выгрузить для склада.");
    },
    onError: (error) => setMessage(error.message),
  });
  const clarification = trpc.orders.clarification.useQuery({ id: order.id }, { enabled: clarifyOpen });

  function save(nextDraft = draft) {
    update.mutate({ id: order.id, data: nextDraft });
  }

  function resolve(kind: "sender" | "address") {
    const next = { ...draft };
    if (kind === "sender") next.senderVerified = true;
    else next.addressApproved = true;
    setDraft(next);
    save(next);
  }

  function updateItem(index: number, patch: Partial<OrderItem>) {
    setDraft((current) => ({
      ...current,
      items: current.items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item),
    }));
  }

  const blockers = order.current.issues.filter((item) => item.severity === "blocker");
  const busy = update.isPending || confirm.isPending;

  return (
    <section className="min-w-0 bg-card lg:h-full lg:overflow-y-auto">
      <div className="border-b border-border px-5 py-6 xl:px-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="section-label mb-2">Карточка заказа</div>
            <div className="flex flex-wrap items-center gap-3">
              <h1 className="font-mono text-2xl font-semibold tracking-[-0.04em] text-primary">{order.current.orderNumber}</h1>
              <StatusBadge status={order.status} />
              <span className="rounded-md bg-background px-2 py-1 text-xs text-muted-foreground">Версия {order.version}</span>
            </div>
            <p className="mt-2 text-sm font-medium text-foreground/70">{order.current.clientName}</p>
          </div>
          <div className="rounded-lg bg-background px-4 py-3 text-right">
            <div className="text-[11px] text-muted-foreground">Итого после скидки</div>
            <div className="mt-1 font-mono text-2xl font-semibold tracking-[-0.04em] text-primary">{money(order.current.total)}</div>
          </div>
        </div>
        <p className="mt-4 max-w-3xl rounded-lg border border-border/70 bg-background/60 px-3 py-2.5 text-xs leading-5 text-muted-foreground">
          <span className="font-semibold text-foreground">Последнее действие:</span> {order.current.lastRationale}
        </p>
      </div>

      {message && (
        <div className="mx-5 mt-5 flex items-center justify-between gap-3 rounded-lg bg-[oklch(0.94_0.025_190)] px-4 py-3 text-sm text-[oklch(0.37_0.06_210)] xl:mx-7" role="status">
          <span>{message}</span>
          <button type="button" onClick={() => setMessage("")} aria-label="Закрыть уведомление" className="rounded p-1 hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" /></button>
        </div>
      )}

      {order.status === "cancelled" ? (
        <div className="mx-5 mt-5 rounded-lg border border-border p-4 xl:mx-7">
          <div className="font-medium">Заказ отменён клиентом</div>
          <p className="mt-1 text-sm text-muted-foreground">Актуальная версия сохранена для аудита. Подтверждение и выгрузка на склад заблокированы.</p>
        </div>
      ) : blockers.length > 0 ? (
        <div className="mx-5 mt-5 xl:mx-7">
          <div className="mb-3 flex items-center gap-2 text-sm font-semibold">
            <AlertCircle className="size-4 text-[oklch(0.58_0.14_55)]" />
            Нужно решить до подтверждения · {blockers.length}
          </div>
          <div className="divide-y divide-[oklch(0.88_0.035_70)] overflow-hidden rounded-xl border border-[oklch(0.87_0.045_70)] bg-[oklch(0.975_0.018_80)] shadow-xs">
            {blockers.map((item) => (
              <div key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="text-sm font-medium">{item.title}</div>
                  <p className="mt-1 text-sm leading-5 text-foreground/65">{item.detail}</p>
                  {item.ruleCode && <span className="mt-2 inline-block font-mono text-xs text-muted-foreground">{item.ruleCode}</span>}
                </div>
                {item.resolvable && (
                  <Button size="sm" variant="outline" onClick={() => resolve(item.resolvable!)} disabled={busy} className="shrink-0 bg-background">
                    {item.resolvable === "sender" ? "Отправитель проверен" : "Адрес согласован"}
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="mx-5 mt-5 flex items-center gap-3 rounded-lg bg-[oklch(0.95_0.035_155)] px-4 py-3 text-sm text-[oklch(0.4_0.1_155)] xl:mx-7">
          <CheckCircle2 className="size-5" />
          {order.status === "confirmed" ? "Все проверки пройдены, заказ подтверждён менеджером." : "Все проверки пройдены. Заказ готов к подтверждению."}
        </div>
      )}

      <div className="px-5 py-6 xl:px-7">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div><div className="section-label mb-1">Позиции</div><h2 className="text-base font-semibold">Состав заказа</h2></div>
          {!editing && order.status !== "cancelled" && (
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}><FilePenLine />Редактировать</Button>
          )}
        </div>

        {editing ? (
          <div className="grid gap-3">
            {draft.items.map((item, index) => (
              <div key={index} className="grid gap-3 rounded-lg border border-border p-4 xl:grid-cols-[1fr_120px_130px_40px] xl:items-end">
                <label className="grid gap-2 text-xs font-medium text-muted-foreground">Товар
                  <select
                    value={item.productCode ?? ""}
                    onChange={(event) => updateItem(index, { productCode: event.target.value || null, candidateProductCodes: [] })}
                    className="h-11 rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="">Выберите товар</option>
                    {products.filter((product) => product.active !== false || draft.items.some((line) => line.productCode === product.code)).map((product) => <option key={product.code} value={product.code}>{product.code} · {product.name}</option>)}
                  </select>
                </label>
                <label className="grid gap-2 text-xs font-medium text-muted-foreground">Количество
                  <Input type="number" min="0" step="any" value={item.quantity ?? ""} onChange={(event) => updateItem(index, { quantity: event.target.value === "" ? null : Number(event.target.value) })} className="h-11" />
                </label>
                <label className="grid gap-2 text-xs font-medium text-muted-foreground">Единица
                  <Input value={item.unit ?? ""} onChange={(event) => updateItem(index, { unit: event.target.value || null })} placeholder="коробка" className="h-11" />
                </label>
                <Button type="button" variant="ghost" size="icon" onClick={() => setDraft((current) => ({ ...current, items: current.items.filter((_, i) => i !== index) }))} aria-label="Удалить позицию" className="h-11 w-11"><Trash2 /></Button>
              </div>
            ))}
            <Button type="button" variant="outline" onClick={() => setDraft((current) => ({ ...current, items: [...current.items, { rawDescription: "Добавлено менеджером", productCode: null, candidateProductCodes: [], quantity: null, unit: null }] }))} className="justify-self-start"><Plus />Добавить позицию</Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[580px] border-collapse text-sm">
              <thead>
                <tr className="border-y border-border bg-background/70 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">
                  <th className="py-3 pr-4">Товар</th>
                  <th className="px-4 py-3">Запрошено</th>
                  <th className="px-4 py-3">Базовые ед.</th>
                  <th className="py-3 pl-4 text-right">Сумма</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {order.current.items.map((item) => {
                  const product = products.find((p) => p.code === item.productCode);
                  const unitPrice = item.unitPrice ?? product?.price;
                  return (
                    <tr key={item.id}>
                      <td className="py-4 pr-4">
                        <div className="font-medium">{item.productName ?? product?.name ?? item.rawDescription}</div>
                        <div className="mt-1 font-mono text-xs text-muted-foreground">{item.productCode ?? "Товар требует уточнения"}</div>
                      </td>
                      <td className="px-4 py-4 whitespace-nowrap">{quantity(item.quantity)} {item.unit ?? ""}</td>
                      <td className="px-4 py-4 whitespace-nowrap">{quantity(item.baseQuantity)} {item.baseUnit ?? product?.baseUnit ?? ""}</td>
                      <td className="py-4 pl-4 text-right font-mono whitespace-nowrap">{item.baseQuantity !== null && unitPrice !== undefined ? money(item.baseQuantity * unitPrice) : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="mt-6 grid gap-6 border-t border-border pt-6 xl:grid-cols-[1fr_1fr]">
          <div>
            <h2 className="mb-4 text-base font-semibold">Условия заказа</h2>
            {editing ? (
              <div className="grid gap-4">
                <label className="grid gap-2 text-xs font-medium text-muted-foreground">Номер заказа
                  <Input value={draft.orderNumber} onChange={(event) => setDraft({ ...draft, orderNumber: event.target.value, customerOrderNumber: event.target.value })} />
                </label>
                <label className="grid gap-2 text-xs font-medium text-muted-foreground">Клиент
                  <select value={draft.clientCode ?? ""} onChange={(event) => setDraft({ ...draft, clientCode: event.target.value || null })} className="h-11 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <option value="">Не определён</option>
                    {clients.map((client) => <option key={client.code} value={client.code}>{client.name}</option>)}
                  </select>
                </label>
                <label className="grid gap-2 text-xs font-medium text-muted-foreground">Дата доставки
                  <Input type="date" value={draft.deliveryDate ?? ""} onChange={(event) => setDraft({ ...draft, deliveryDate: event.target.value || null })} />
                </label>
                <label className="grid gap-2 text-xs font-medium text-muted-foreground">Тип адреса
                  <select value={draft.addressType} onChange={(event) => setDraft({ ...draft, addressType: event.target.value as EditableOrderInput["addressType"], addressApproved: false })} className="h-11 rounded-md border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <option value="contract">Договорной</option>
                    <option value="new">Новый адрес</option>
                    <option value="missing">Не указан</option>
                  </select>
                </label>
                {draft.addressType === "new" && <label className="grid gap-2 text-xs font-medium text-muted-foreground">Новый адрес
                  <Input value={draft.addressText ?? ""} onChange={(event) => setDraft({ ...draft, addressText: event.target.value })} />
                </label>}
              </div>
            ) : (
              <dl className="grid gap-4 text-sm">
                <div className="grid grid-cols-[110px_1fr] gap-3"><dt className="text-muted-foreground">Доставка</dt><dd className="font-medium">{dateRu(order.current.deliveryDate)}</dd></div>
                <div className="grid grid-cols-[110px_1fr] gap-3"><dt className="text-muted-foreground">Адрес</dt><dd className="leading-5">{resolvedAddress(order, clients)}</dd></div>
                <div className="grid grid-cols-[110px_1fr] gap-3"><dt className="text-muted-foreground">Скидка</dt><dd>{order.current.discountPercent}% по договору</dd></div>
                <div className="grid grid-cols-[110px_1fr] gap-3"><dt className="text-muted-foreground">Минимум</dt><dd>{money(order.current.minTotal)}</dd></div>
              </dl>
            )}
          </div>
          <div>
            <h2 className="mb-4 text-base font-semibold">Проверки по правилам</h2>
            <div className="grid gap-3">
              {order.current.checks.map((check) => (
                <div key={check.code} className="flex gap-3 text-sm">
                  {check.status === "pass" ? <Check className="mt-0.5 size-4 shrink-0 text-[oklch(0.48_0.11_155)]" /> : check.status === "info" ? <Info className="mt-0.5 size-4 shrink-0 text-primary" /> : check.status === "blocker" ? <AlertCircle className="mt-0.5 size-4 shrink-0 text-[oklch(0.58_0.14_55)]" /> : <Circle className="mt-0.5 size-4 shrink-0" />}
                  <div><span className="font-medium">{check.label}</span><span className="ml-2 font-mono text-[11px] text-muted-foreground">{check.ruleCode}</span><p className="mt-0.5 leading-5 text-muted-foreground">{check.detail}</p></div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      <div className="sticky bottom-0 border-t border-border bg-card/95 px-5 py-4 shadow-[0_-8px_20px_rgb(9_55_83/0.03)] backdrop-blur-md xl:px-7">
        {editing ? (
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => { setDraft(toDraft(order)); setEditing(false); }} disabled={busy}>Отмена</Button>
            <Button onClick={() => save()} disabled={busy}>{update.isPending ? <LoaderCircle className="animate-spin" /> : <Save />}Сохранить и проверить</Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-xs text-muted-foreground">{order.status === "ready" ? "Проверки пройдены — решение за менеджером" : order.status === "confirmed" ? "Актуальная версия готова к выгрузке" : "Сначала устраните блокирующие замечания"}</div>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => { setClarifyOpen(true); setCopied(false); }} disabled={order.status === "cancelled"}><MailQuestion />Вопрос клиенту</Button>
              {order.status === "confirmed" ? (
                <Button onClick={() => downloadCsv(order, products, clients)} disabled={!references.data}><Download />Экспорт CSV</Button>
              ) : (
                <Button onClick={() => confirm.mutate({ id: order.id })} disabled={order.status !== "ready" || busy}>{confirm.isPending ? <LoaderCircle className="animate-spin" /> : <ChevronRight />}Подтвердить заказ</Button>
              )}
            </div>
          </div>
        )}
      </div>

      <Dialog open={clarifyOpen} onOpenChange={setClarifyOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Черновик уточнения клиенту</DialogTitle>
            <DialogDescription>Сформирован только по неразрешённым замечаниям актуальной версии.</DialogDescription>
          </DialogHeader>
          <pre className="max-h-[45dvh] overflow-y-auto whitespace-pre-wrap rounded-lg bg-muted p-4 font-sans text-sm leading-6">{clarification.data?.text ?? "Формируем вопросы…"}</pre>
          <div className="flex justify-end">
            <Button
              disabled={!clarification.data}
              onClick={async () => {
                if (!clarification.data) return;
                await navigator.clipboard.writeText(clarification.data.text);
                setCopied(true);
              }}
            >
              {copied ? <Check /> : <Clipboard />}{copied ? "Скопировано" : "Скопировать текст"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
