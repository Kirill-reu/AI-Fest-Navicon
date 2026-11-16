import { useState, type FormEvent } from "react";
import { AlertCircle, ArrowRight, LoaderCircle } from "lucide-react";
import type { OrderDTO } from "@contracts/types";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onProcessed: (order: OrderDTO) => void;
  orders: OrderDTO[];
}

type TargetMode = "new" | "existing";

export function NewEmailDialog({ open, onOpenChange, onProcessed, orders }: Props) {
  const utils = trpc.useUtils();
  const references = trpc.orders.references.useQuery(undefined, { enabled: open });
  const [mode, setMode] = useState<TargetMode>("new");
  const [selectedOrderId, setSelectedOrderId] = useState("");
  const [sender, setSender] = useState("buy@vektor.example");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [receivedAt, setReceivedAt] = useState("2026-11-16T14:00");
  const [error, setError] = useState("");
  const attentionOrders = orders.filter((order) => order.status === "needs_attention");

  const validSelectedOrderId = attentionOrders.some((order) => String(order.id) === selectedOrderId) ? selectedOrderId : "";

  const mutation = trpc.orders.processEmail.useMutation({
    onSuccess: async (order) => {
      await utils.orders.workspace.invalidate();
      onProcessed(order);
      setSubject("");
      setBody("");
      setError("");
      setMode("new");
      setSelectedOrderId("");
      onOpenChange(false);
    },
    onError: (err) => setError(err.message),
  });

  function chooseOrder(value: string) {
    setSelectedOrderId(value);
    const order = attentionOrders.find((item) => String(item.id) === value);
    if (!order) return;
    const client = references.data?.clients.find((item) => item.code === order.current.clientCode);
    if (client) setSender(client.email);
    if (!subject.trim()) setSubject(`Дополнение к заказу ${order.current.orderNumber}`);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    if (!subject.trim() || !body.trim()) {
      setError("Заполните тему и текст письма.");
      return;
    }
    if (mode === "existing" && !validSelectedOrderId) {
      setError("Выберите заказ, к которому относится письмо.");
      return;
    }
    mutation.mutate({
      sender: sender.trim(),
      subject: subject.trim(),
      body: body.trim(),
      receivedAt,
      target: mode === "new" ? { mode } : { mode, orderId: Number(validSelectedOrderId) },
    });
  }

  return (
    <Dialog open={open} onOpenChange={(value) => { if (!mutation.isPending) onOpenChange(value); }}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-2xl tracking-[-0.02em]">Разобрать новое письмо</DialogTitle>
          <DialogDescription>Выберите, создать отдельный заказ или связать письмо с уже созданным. ИИ извлечёт данные, а окончательное решение останется за менеджером.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4 pt-2">
          <fieldset disabled={mutation.isPending} className="grid min-w-0 gap-4">
            <div role="radiogroup" aria-label="Куда добавить письмо" className="grid gap-2 sm:grid-cols-2">
              <label className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 text-sm font-medium transition-all duration-200 ${mode === "new" ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}>
                <input type="radio" name="target-mode" value="new" checked={mode === "new"} onChange={() => setMode("new")} className="size-4 accent-primary" />
                Новый заказ
              </label>
              <label className={`flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-4 text-sm font-medium transition-all duration-200 ${mode === "existing" ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50"}`}>
                <input type="radio" name="target-mode" value="existing" checked={mode === "existing"} onChange={() => setMode("existing")} className="size-4 accent-primary" />
                Созданный заказ
              </label>
            </div>

            {mode === "existing" && (
              <label className="grid gap-2 text-sm font-medium">Заказ со статусом «Требует внимания»
                <select aria-label="Заказ со статусом «Требует внимания»" required value={validSelectedOrderId} onChange={(event) => chooseOrder(event.target.value)} className="h-11 rounded-lg border border-input bg-card px-3 text-sm shadow-xs outline-none transition-all focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/20">
                  <option value="">Выберите заказ</option>
                  {attentionOrders.map((order) => <option key={order.id} value={order.id}>{order.current.orderNumber} · {order.current.clientName}</option>)}
                </select>
                <span className="text-xs font-normal leading-5 text-muted-foreground">
                  {attentionOrders.length > 0 ? "Письмо будет привязано именно к выбранному заказу, а не сопоставлено только по номеру." : "Сейчас нет заказов, требующих внимания. Выберите «Новый заказ»."}
                </span>
              </label>
            )}
            {mode === "new" && <p className="-mt-1 text-xs leading-5 text-muted-foreground">Будет создана отдельная запись, даже если в письме указан номер другого заказа.</p>}

            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-medium">Отправитель
                <Input type="email" value={sender} onChange={(event) => setSender(event.target.value)} required autoComplete="off" />
              </label>
              <label className="grid gap-2 text-sm font-medium">Получено
                <Input type="datetime-local" value={receivedAt} onChange={(event) => setReceivedAt(event.target.value)} required />
              </label>
            </div>
            <label className="grid gap-2 text-sm font-medium">Тема
              <Input value={subject} onChange={(event) => setSubject(event.target.value)} placeholder={mode === "existing" ? "Например: Уточнение по заказу" : "Например: Новый заказ"} required />
            </label>
            <label className="grid gap-2 text-sm font-medium">Текст письма
              <Textarea value={body} onChange={(event) => setBody(event.target.value)} placeholder="Вставьте письмо клиента в свободной форму…" className="min-h-40 leading-6" required />
            </label>
          </fieldset>
          {error && (
            <div role="alert" className="flex gap-3 rounded-lg bg-[oklch(0.95_0.035_25)] p-3 text-sm leading-5 text-[oklch(0.43_0.14_25)]">
              <AlertCircle className="mt-0.5 size-4 shrink-0" /><span>{error}</span>
            </div>
          )}
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>Отмена</Button>
            <Button type="submit" disabled={mutation.isPending || (mode === "existing" && !validSelectedOrderId)} className="min-h-11">
              {mutation.isPending ? <LoaderCircle className="animate-spin" /> : <ArrowRight />}
              {mutation.isPending ? "ИИ разбирает письмо…" : mode === "existing" ? "Обновить выбранный заказ" : "Сформировать новый заказ"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
