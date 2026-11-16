import { useEffect, useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import type { Client } from "@contracts/types";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface ClientForm {
  code: string;
  name: string;
  email: string;
  address: string;
  minTotal: string;
  discount: string;
}

const emptyForm: ClientForm = { code: "", name: "", email: "", address: "", minTotal: "0", discount: "0" };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: Client | null;
  suggestedCode: string;
  onSaved: (message: string) => void;
}

export function ClientDialog({ open, onOpenChange, client, suggestedCode, onSaved }: Props) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState<ClientForm>(emptyForm);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm(client ? {
      code: client.code,
      name: client.name,
      email: client.email,
      address: client.address,
      minTotal: String(client.minTotal),
      discount: String(client.discount),
    } : { ...emptyForm, code: suggestedCode });
  }, [open, client, suggestedCode]);

  const create = trpc.orders.createClient.useMutation({
    onSuccess: async () => {
      await utils.orders.references.invalidate();
      onSaved(`Клиент ${form.name.trim()} добавлен в справочник.`);
      onOpenChange(false);
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const update = trpc.orders.updateClient.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.orders.references.invalidate(), utils.orders.workspace.invalidate()]);
      onSaved(`Карточка ${form.name.trim()} обновлена. Открытые заказы перепроверены.`);
      onOpenChange(false);
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const pending = create.isPending || update.isPending;

  function patch<K extends keyof ClientForm>(key: K, value: ClientForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const minTotal = Number(form.minTotal);
    const discount = Number(form.discount);
    if (!Number.isFinite(minTotal) || !Number.isFinite(discount) || minTotal < 0 || discount < 0 || discount > 100) {
      setError("Минимальная сумма не может быть отрицательной, скидка должна быть от 0 до 100%.");
      return;
    }
    const input = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      email: form.email.trim().toLowerCase(),
      address: form.address.trim(),
      minTotal,
      discount,
    };
    if (client) update.mutate(input);
    else create.mutate(input);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{client ? `Изменить ${client.code}` : "Новый клиент"}</DialogTitle>
          <DialogDescription>Доверенная почта подтверждает отправителя, а адрес, минимум и скидка применяются в бизнес-правилах.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid min-h-0 gap-5 overflow-y-auto pr-1">
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Код клиента
              <Input required maxLength={64} pattern="[A-Za-z0-9_\-]+" value={form.code} onChange={(event) => patch("code", event.target.value)} disabled={Boolean(client)} className="h-11 font-mono" />
            </label>
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Наименование организации
              <Input required maxLength={500} value={form.name} onChange={(event) => patch("name", event.target.value)} className="h-11" placeholder="ООО «Название»" />
            </label>
          </div>
          <label className="grid gap-2 text-xs font-medium text-muted-foreground">Доверенная почта
            <Input required type="email" maxLength={320} value={form.email} onChange={(event) => patch("email", event.target.value)} className="h-11" placeholder="zakup@company.ru" />
          </label>
          <label className="grid gap-2 text-xs font-medium text-muted-foreground">Договорной адрес доставки
            <Textarea required rows={3} maxLength={2000} value={form.address} onChange={(event) => patch("address", event.target.value)} placeholder="Город, улица, дом, офис" />
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Минимальная сумма заказа, ₽
              <Input required type="number" min="0" step="0.01" value={form.minTotal} onChange={(event) => patch("minTotal", event.target.value)} className="h-11 font-mono" />
            </label>
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Скидка по договору, %
              <Input required type="number" min="0" max="100" step="0.01" value={form.discount} onChange={(event) => patch("discount", event.target.value)} className="h-11 font-mono" />
            </label>
          </div>
          {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Отмена</Button>
            <Button type="submit" disabled={pending}>{pending && <LoaderCircle className="animate-spin" />}{client ? "Сохранить изменения" : "Добавить клиента"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
