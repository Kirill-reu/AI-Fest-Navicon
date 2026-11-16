import { useState } from "react";
import { LoaderCircle, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Client, Product } from "@contracts/types";
import { trpc } from "@/providers/trpc";
import { money, quantity } from "@/lib/format";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ClientDialog } from "./ClientDialog";
import { ProductDialog } from "./ProductDialog";

type Tab = "products" | "clients" | "rules";

function nextCode(items: { code: string }[], prefix: string) {
  const max = items.reduce((current, item) => {
    const match = item.code.match(new RegExp(`^${prefix}(\\d+)$`, "i"));
    return match ? Math.max(current, Number(match[1])) : current;
  }, 0);
  return `${prefix}${String(max + 1).padStart(2, "0")}`;
}

export function ReferenceView() {
  const utils = trpc.useUtils();
  const references = trpc.orders.references.useQuery();
  const [tab, setTab] = useState<Tab>("products");
  const [notice, setNotice] = useState("");
  const [productEditor, setProductEditor] = useState<{ open: boolean; product: Product | null }>({ open: false, product: null });
  const [clientEditor, setClientEditor] = useState<{ open: boolean; client: Client | null }>({ open: false, client: null });
  const [deleting, setDeleting] = useState<Product | null>(null);

  const remove = trpc.orders.deleteProduct.useMutation({
    onSuccess: async () => {
      await Promise.all([utils.orders.references.invalidate(), utils.orders.workspace.invalidate()]);
      setNotice(`Товар ${deleting?.code} удалён из активного справочника.`);
      setDeleting(null);
    },
  });

  const allProducts = references.data?.products ?? [];
  const products = allProducts.filter((product) => product.active !== false);
  const clients = references.data?.clients ?? [];
  const rules = references.data?.rules ?? [];
  const tabs: { id: Tab; label: string; count: number }[] = [
    { id: "products", label: "Товары", count: products.length },
    { id: "clients", label: "Клиенты", count: clients.length },
    { id: "rules", label: "Правила", count: rules.length },
  ];

  return (
    <section className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 xl:px-8 xl:py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="section-label">Единая база для агента</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">Товары, клиенты и правила</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Клиенты и товары сохраняются в базе и сразу используются ИИ и проверками новых заказов.</p>
        </div>
        {tab === "products" && <Button onClick={() => setProductEditor({ open: true, product: null })}><Plus />Добавить товар</Button>}
        {tab === "clients" && <Button onClick={() => setClientEditor({ open: true, client: null })}><Plus />Добавить клиента</Button>}
      </div>

      <div className="mt-6 inline-flex max-w-full gap-1 overflow-x-auto rounded-xl border border-border bg-card p-1 shadow-xs" role="tablist" aria-label="Разделы справочников">
        {tabs.map((item) => (
          <button
            key={item.id}
            id={`tab-${item.id}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-controls={`panel-${item.id}`}
            onClick={() => setTab(item.id)}
            className={`min-h-10 shrink-0 rounded-lg px-4 text-sm font-medium transition-all duration-200 ${tab === item.id ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:bg-background hover:text-foreground"}`}
          >
            {item.label} · {item.count}
          </button>
        ))}
      </div>

      {notice && (
        <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-primary/10 bg-accent px-4 py-3 text-sm text-primary shadow-xs" role="status">
          <span>{notice}</span>
          <button type="button" aria-label="Закрыть уведомление" onClick={() => setNotice("")} className="rounded p-1 hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" /></button>
        </div>
      )}

      {references.isLoading ? (
        <div className="flex min-h-48 items-center justify-center gap-2 text-sm text-muted-foreground" role="status"><LoaderCircle className="size-4 animate-spin" />Загружаем справочники…</div>
      ) : references.isError ? (
        <div className="mt-6 border-y border-border py-8 text-center" role="alert">
          <p className="text-sm text-destructive">{references.error.message}</p>
          <Button variant="outline" className="mt-4" onClick={() => references.refetch()}>Повторить загрузку</Button>
        </div>
      ) : tab === "products" ? (
        <div id="panel-products" role="tabpanel" aria-labelledby="tab-products" className="mt-6">
          {products.length === 0 ? (
            <div className="border-y border-border py-12 text-center">
              <p className="font-medium">В активном справочнике нет товаров</p>
              <p className="mt-2 text-sm text-muted-foreground">Добавьте товар, чтобы ИИ мог распознавать его в новых письмах.</p>
              <Button className="mt-5" onClick={() => setProductEditor({ open: true, product: null })}><Plus />Добавить товар</Button>
            </div>
          ) : (
            <div className="app-card overflow-x-auto">
              <table className="w-full min-w-[980px] border-collapse text-sm">
                <thead><tr className="border-b border-border bg-background/70 text-left text-[11px] uppercase tracking-[0.06em] text-muted-foreground"><th className="px-4 py-3 font-medium">Код</th><th className="px-4 py-3 font-medium">Наименование и синонимы</th><th className="px-4 py-3 font-medium">Базовая ед.</th><th className="px-4 py-3 font-medium">Крупная упаковка</th><th className="px-4 py-3 text-right font-medium">Цена</th><th className="px-4 py-3 text-right font-medium">Остаток</th><th className="px-4 py-3 text-right font-medium">Действия</th></tr></thead>
                <tbody className="divide-y divide-border">
                  {products.map((product) => (
                    <tr key={product.code} className="align-top transition-colors hover:bg-background/60">
                      <td className="px-4 py-4 font-mono font-medium">{product.code}</td>
                      <td className="max-w-md px-4 py-4"><div className="font-medium">{product.name}</div><div className="mt-1 text-xs leading-5 text-muted-foreground">{product.aliases.length ? product.aliases.join(" · ") : "Синонимы не указаны"}</div></td>
                      <td className="px-4 py-4 font-mono text-xs">{product.baseUnit}</td>
                      <td className="px-4 py-4">{product.packageName} · <span className="font-mono text-xs">{quantity(product.packageSize)} {product.baseUnit}</span></td>
                      <td className="px-4 py-4 text-right font-mono whitespace-nowrap">{money(product.price)}</td>
                      <td className="px-4 py-4 text-right font-mono">{quantity(product.stock)}</td>
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-1">
                          <Button type="button" variant="ghost" size="icon" aria-label={`Изменить ${product.code}`} onClick={() => setProductEditor({ open: true, product })}><Pencil /></Button>
                          <Button type="button" variant="ghost" size="icon" aria-label={`Удалить ${product.code}`} onClick={() => { remove.reset(); setDeleting(product); }} className="text-destructive hover:text-destructive"><Trash2 /></Button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      ) : tab === "clients" ? (
        <div id="panel-clients" role="tabpanel" aria-labelledby="tab-clients" className="mt-6 grid gap-4 md:grid-cols-2">
          {clients.map((client) => (
            <article key={client.code} className="app-card p-5 transition-shadow duration-200 hover:shadow-md">
              <div className="flex items-start justify-between gap-3">
                <div><div className="font-mono text-xs text-muted-foreground">{client.code}</div><h2 className="mt-1 font-semibold">{client.name}</h2></div>
                <Button type="button" variant="ghost" size="sm" onClick={() => setClientEditor({ open: true, client })}><Pencil />Изменить</Button>
              </div>
              <dl className="mt-4 grid gap-3 text-sm">
                <div><dt className="text-xs text-muted-foreground">Доверенная почта</dt><dd className="mt-1 break-all font-mono text-xs">{client.email}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Договорной адрес</dt><dd className="mt-1 leading-5">{client.address}</dd></div>
                <div className="flex flex-wrap gap-5 border-t border-border pt-3"><div><dt className="text-xs text-muted-foreground">Минимум</dt><dd className="mt-1 font-mono">{money(client.minTotal)}</dd></div><div><dt className="text-xs text-muted-foreground">Скидка</dt><dd className="mt-1 font-mono">{client.discount}%</dd></div></div>
              </dl>
            </article>
          ))}
          {clients.length === 0 && <div className="col-span-full border-y border-border py-12 text-center text-sm text-muted-foreground">Добавьте первого клиента, чтобы новые письма можно было связать с карточкой.</div>}
        </div>
      ) : (
        <div id="panel-rules" role="tabpanel" aria-labelledby="tab-rules" className="app-card mt-6 divide-y divide-border overflow-hidden px-5">
          {rules.map((rule) => (
            <article key={rule.code} className="grid gap-3 py-5 md:grid-cols-[80px_220px_1fr]">
              <div className="font-mono text-sm font-semibold">{rule.code}</div><div className="text-sm font-medium">{rule.topic}</div><p className="text-sm leading-6 text-muted-foreground">{rule.text}</p>
            </article>
          ))}
        </div>
      )}

      <ProductDialog open={productEditor.open} onOpenChange={(open) => setProductEditor((current) => ({ ...current, open }))} product={productEditor.product} suggestedCode={nextCode(allProducts, "P")} onSaved={setNotice} />
      <ClientDialog open={clientEditor.open} onOpenChange={(open) => setClientEditor((current) => ({ ...current, open }))} client={clientEditor.client} suggestedCode={nextCode(clients, "C")} onSaved={setNotice} />

      <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => { if (!open && !remove.isPending) setDeleting(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить {deleting?.code} из справочника?</AlertDialogTitle>
            <AlertDialogDescription className="leading-6">«{deleting?.name}» не будет предлагаться для новых писем и заказов. В уже созданных заказах наименование, цена и история сохранятся.</AlertDialogDescription>
          </AlertDialogHeader>
          {remove.isError && <p role="alert" className="text-sm text-destructive">{remove.error.message}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Отмена</AlertDialogCancel>
            <AlertDialogAction disabled={remove.isPending} onClick={(event) => { event.preventDefault(); if (deleting) remove.mutate({ code: deleting.code }); }} className="bg-destructive text-white hover:bg-destructive/90">
              {remove.isPending && <LoaderCircle className="animate-spin" />}Удалить товар
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
