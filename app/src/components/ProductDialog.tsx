import { useEffect, useState, type FormEvent } from "react";
import { LoaderCircle } from "lucide-react";
import type { Product } from "@contracts/types";
import { trpc } from "@/providers/trpc";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

interface ProductForm {
  code: string;
  name: string;
  aliases: string;
  baseUnit: string;
  packageName: string;
  packageSize: string;
  price: string;
  stock: string;
}

const emptyForm: ProductForm = {
  code: "",
  name: "",
  aliases: "",
  baseUnit: "шт",
  packageName: "коробка",
  packageSize: "1",
  price: "",
  stock: "0",
};

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: Product | null;
  suggestedCode: string;
  onSaved: (message: string) => void;
}

export function ProductDialog({ open, onOpenChange, product, suggestedCode, onSaved }: Props) {
  const utils = trpc.useUtils();
  const [form, setForm] = useState<ProductForm>(emptyForm);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open) return;
    setError("");
    setForm(product ? {
      code: product.code,
      name: product.name,
      aliases: product.aliases.join("\n"),
      baseUnit: product.baseUnit,
      packageName: product.packageName,
      packageSize: String(product.packageSize),
      price: String(product.price),
      stock: String(product.stock),
    } : { ...emptyForm, code: suggestedCode });
  }, [open, product, suggestedCode]);

  const create = trpc.orders.createProduct.useMutation({
    onSuccess: async () => {
      await utils.orders.references.invalidate();
      onSaved(`Товар ${form.code.trim().toUpperCase()} добавлен в справочник.`);
      onOpenChange(false);
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const update = trpc.orders.updateProduct.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.orders.references.invalidate(), utils.orders.workspace.invalidate()]);
      onSaved(`Товар ${form.code} обновлён. Открытые заказы пересчитаны.`);
      onOpenChange(false);
    },
    onError: (mutationError) => setError(mutationError.message),
  });
  const pending = create.isPending || update.isPending;

  function patch<K extends keyof ProductForm>(key: K, value: ProductForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    setError("");
    const price = Number(form.price);
    const stock = Number(form.stock);
    const packageSize = Number(form.packageSize);
    if (![price, stock, packageSize].every(Number.isFinite) || price < 0 || stock < 0 || packageSize <= 0) {
      setError("Проверьте цену, остаток и размер упаковки.");
      return;
    }
    const input = {
      code: form.code.trim().toUpperCase(),
      name: form.name.trim(),
      aliases: form.aliases.split(/[,;\n]+/).map((alias) => alias.trim()).filter(Boolean),
      baseUnit: form.baseUnit.trim(),
      packageName: form.packageName.trim(),
      packageSize,
      price,
      stock,
    };
    if (product) update.mutate(input);
    else create.mutate(input);
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!pending) onOpenChange(next); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{product ? `Изменить ${product.code}` : "Новый товар"}</DialogTitle>
          <DialogDescription>Название и синонимы используются ИИ при разборе писем. Цена и остаток участвуют в проверках.</DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid min-h-0 gap-5 overflow-y-auto pr-1">
          <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Код товара
              <Input required maxLength={64} pattern="[A-Za-z0-9_\-]+" value={form.code} onChange={(event) => patch("code", event.target.value)} disabled={Boolean(product)} className="h-11 font-mono" />
            </label>
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Полное наименование
              <Input required maxLength={500} value={form.name} onChange={(event) => patch("name", event.target.value)} className="h-11" placeholder="Например: Бумага А4, 80 г/м²" />
            </label>
          </div>
          <label className="grid gap-2 text-xs font-medium text-muted-foreground">Синонимы и варианты в письмах
            <Textarea rows={3} value={form.aliases} onChange={(event) => patch("aliases", event.target.value)} placeholder="Каждый вариант с новой строки или через запятую" />
          </label>
          <div className="grid gap-4 sm:grid-cols-3">
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Базовая единица
              <Input required maxLength={64} value={form.baseUnit} onChange={(event) => patch("baseUnit", event.target.value)} className="h-11" placeholder="шт" />
            </label>
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Крупная упаковка
              <Input required maxLength={128} value={form.packageName} onChange={(event) => patch("packageName", event.target.value)} className="h-11" placeholder="коробка" />
            </label>
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Базовых ед. в упаковке
              <Input required type="number" min="0.0001" step="any" value={form.packageSize} onChange={(event) => patch("packageSize", event.target.value)} className="h-11 font-mono" />
            </label>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Цена за базовую единицу, ₽
              <Input required type="number" min="0" step="0.01" value={form.price} onChange={(event) => patch("price", event.target.value)} className="h-11 font-mono" />
            </label>
            <label className="grid gap-2 text-xs font-medium text-muted-foreground">Остаток, базовых единиц
              <Input required type="number" min="0" step="any" value={form.stock} onChange={(event) => patch("stock", event.target.value)} className="h-11 font-mono" />
            </label>
          </div>
          {error && <p role="alert" className="rounded-md bg-destructive/10 px-3 py-2 text-sm text-destructive">{error}</p>}
          <div className="flex flex-col-reverse gap-2 border-t border-border pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>Отмена</Button>
            <Button type="submit" disabled={pending}>{pending && <LoaderCircle className="animate-spin" />}{product ? "Сохранить изменения" : "Добавить товар"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
