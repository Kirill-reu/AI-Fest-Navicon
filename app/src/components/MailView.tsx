import { useState, type FormEvent } from "react";
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Eye,
  LoaderCircle,
  MailCheck,
  MailX,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import type { MailboxCategory, MailboxView, MailMessageDTO, MailMessageStatus } from "@contracts/types";
import { trpc } from "@/providers/trpc";
import { cn } from "@/lib/utils";
import { dateTimeRu } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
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

const categoryLabels: Record<MailboxCategory, string> = {
  new_order: "Новый заказ",
  update: "Изменение",
  clarification: "Дополнение",
  cancellation: "Отмена",
  not_order: "Не по заказам",
  uncertain: "Неоднозначно",
};

const statusLabels: Record<MailMessageStatus, string> = {
  processed: "Обработано",
  skipped: "Пропущено",
  review: "На проверку",
  error: "Ошибка",
};

const statusClasses: Record<MailMessageStatus, string> = {
  processed: "bg-[oklch(0.93_0.045_155)] text-[oklch(0.38_0.1_155)]",
  skipped: "bg-muted text-muted-foreground",
  review: "bg-[oklch(0.94_0.055_75)] text-[oklch(0.43_0.1_60)]",
  error: "bg-[oklch(0.95_0.035_25)] text-[oklch(0.43_0.14_25)]",
};

type JournalFilter = "all" | "review" | "skipped";

interface Props {
  onOpenOrder: (orderId: number) => void;
}

interface ContentProps extends Props {
  mailbox: MailboxView | null;
  messages: MailMessageDTO[];
  refresh: () => void;
  isFetching: boolean;
}

function MailContent({ mailbox, messages, onOpenOrder, refresh, isFetching }: ContentProps) {
  const utils = trpc.useUtils();
  const [email, setEmail] = useState(mailbox?.email ?? "");
  const [host, setHost] = useState(mailbox?.host ?? "");
  const [port, setPort] = useState(String(mailbox?.port ?? 993));
  const [secure, setSecure] = useState(mailbox?.secure ?? true);
  const [password, setPassword] = useState("");
  const [autoSync, setAutoSync] = useState(mailbox?.autoSync ?? false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<JournalFilter>("all");
  const [disconnectOpen, setDisconnectOpen] = useState(false);


  const save = trpc.mail.save.useMutation({
    onSuccess: async () => {
      setPassword("");
      setError("");
      setNotice("Подключение проверено, настройки почты сохранены.");
      await utils.mail.state.invalidate();
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const sync = trpc.mail.sync.useMutation({
    onSuccess: async (result) => {
      setError("");
      setNotice(`Проверка завершена: ${result.found} писем · обработано ${result.processed} · пропущено ${result.skipped} · на проверку ${result.review} · ошибок ${result.errors}.`);
      await Promise.all([utils.mail.state.invalidate(), utils.orders.workspace.invalidate()]);
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  const autoSyncMutation = trpc.mail.setAutoSync.useMutation({
    onSuccess: async () => {
      setError("");
      await utils.mail.state.invalidate();
    },
    onError: (mutationError) => {
      setAutoSync(mailbox?.autoSync ?? false);
      setError(mutationError.message);
    },
  });

  const disconnect = trpc.mail.disconnect.useMutation({
    onSuccess: async () => {
      setDisconnectOpen(false);
      setNotice("Почтовый ящик отключён. Журнал и заказы сохранены.");
      setPassword("");
      await utils.mail.state.invalidate();
    },
    onError: (mutationError) => setError(mutationError.message),
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    setNotice("");
    setError("");
    const numericPort = Number(port);
    if (!Number.isInteger(numericPort) || numericPort < 1 || numericPort > 65535) {
      setError("Укажите порт от 1 до 65535.");
      return;
    }
    if (!mailbox && !password.trim()) {
      setError("Введите пароль приложения для почтового ящика.");
      return;
    }
    save.mutate({ email, host, port: numericPort, secure, password: password || undefined, autoSync });
  }

  function changeAutoSync(enabled: boolean) {
    setAutoSync(enabled);
    if (mailbox) autoSyncMutation.mutate({ enabled });
  }

  const visibleMessages = messages.filter((message) => {
    if (filter === "review") return message.status === "review" || message.status === "error";
    if (filter === "skipped") return message.status === "skipped";
    return true;
  });
  const reviewCount = messages.filter((message) => message.status === "review" || message.status === "error").length;
  const skippedCount = messages.filter((message) => message.status === "skipped").length;


  return (
    <section className="mx-auto max-w-[1500px] px-4 py-6 sm:px-6 xl:px-8 xl:py-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="section-label">Входящие под контролем</div>
          <h1 className="mt-2 text-2xl font-semibold tracking-[-0.03em]">Почта и журнал обработки</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-muted-foreground">Получает новые входящие по IMAP, отделяет заказы от остальной переписки и сохраняет объяснение каждого решения.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={refresh} disabled={isFetching}><RefreshCw className={isFetching ? "animate-spin" : ""} />Обновить журнал</Button>
          {mailbox && <Button onClick={() => { setNotice(""); setError(""); sync.mutate(); }} disabled={sync.isPending}>{sync.isPending ? <LoaderCircle className="animate-spin" /> : <MailCheck />}{sync.isPending ? "Проверяем почту…" : "Проверить сейчас"}</Button>}
        </div>
      </div>

      {(notice || error) && (
        <div className={cn("mt-5 flex items-start justify-between gap-3 rounded-lg px-4 py-3 text-sm leading-6", error ? "bg-[oklch(0.95_0.035_25)] text-[oklch(0.43_0.14_25)]" : "bg-[oklch(0.94_0.025_190)] text-[oklch(0.37_0.06_210)]")} role={error ? "alert" : "status"}>
          <div className="flex gap-3">{error ? <AlertCircle className="mt-1 size-4 shrink-0" /> : <CheckCircle2 className="mt-1 size-4 shrink-0" />}<span>{error || notice}</span></div>
          <button type="button" aria-label="Закрыть уведомление" onClick={() => { setNotice(""); setError(""); }} className="rounded p-1 hover:bg-background/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"><X className="size-4" /></button>
        </div>
      )}

      <div className="mt-7 grid gap-5 lg:grid-cols-[minmax(0,1fr)_330px]">
        <form onSubmit={submit} className="app-card p-5 sm:p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="font-semibold">Подключение ящика</h2>
              <p className="mt-1 text-sm leading-6 text-muted-foreground">Используйте отдельный пароль приложения, а не основной пароль почты.</p>
            </div>
            {mailbox && <span className="shrink-0 rounded-full bg-[oklch(0.93_0.045_155)] px-2.5 py-1 text-xs font-medium text-[oklch(0.38_0.1_155)]">Подключён</span>}
          </div>

          <fieldset disabled={save.isPending || disconnect.isPending} className="mt-5 grid min-w-0 gap-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="grid gap-2 text-sm font-medium">Почтовый адрес
                <Input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="orders@company.ru" required autoComplete="username" />
              </label>
              <label className="grid gap-2 text-sm font-medium">Пароль приложения
                <Input type="password" value={password} onChange={(event) => setPassword(event.target.value)} placeholder={mailbox ? "Оставьте пустым, чтобы не менять" : "Пароль приложения"} required={!mailbox} autoComplete="new-password" />
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
              <label className="grid gap-2 text-sm font-medium">IMAP-сервер
                <Input value={host} onChange={(event) => setHost(event.target.value)} placeholder="imap.yandex.ru" required autoComplete="off" />
              </label>
              <label className="grid gap-2 text-sm font-medium">Порт
                <Input type="number" inputMode="numeric" min={1} max={65535} value={port} onChange={(event) => setPort(event.target.value)} required />
              </label>
            </div>
            <div className="flex min-h-11 items-center justify-between gap-4 py-1">
              <label htmlFor="mail-secure" className="cursor-pointer text-sm font-medium">TLS сразу при подключении<span className="mt-0.5 block text-xs font-normal text-muted-foreground">Обычно включено для порта 993</span></label>
              <Switch id="mail-secure" checked={secure} onCheckedChange={setSecure} aria-label="TLS сразу при подключении" />
            </div>
            <div className="flex min-h-11 items-center justify-between gap-4 border-t border-border pt-4">
              <label htmlFor="mail-autosync" className="cursor-pointer text-sm font-medium">Проверять автоматически<span className="mt-0.5 block text-xs font-normal text-muted-foreground">Новые непрочитанные письма примерно каждые 5 минут</span></label>
              <Switch id="mail-autosync" checked={autoSync} onCheckedChange={changeAutoSync} disabled={autoSyncMutation.isPending} aria-label="Проверять почту автоматически" />
            </div>
          </fieldset>

          {mailbox?.lastSyncAt && <p className="mt-4 text-xs text-muted-foreground">Последняя проверка: {dateTimeRu(mailbox.lastSyncAt)}{mailbox.lastError ? ` · ${mailbox.lastError}` : ""}</p>}
          <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            {mailbox ? <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => setDisconnectOpen(true)} disabled={disconnect.isPending}><Trash2 />Отключить ящик</Button> : <span />}
            <Button type="submit" disabled={save.isPending || sync.isPending} className="min-h-11">{save.isPending ? <LoaderCircle className="animate-spin" /> : <PlugZap />}{save.isPending ? "Проверяем подключение…" : "Сохранить и проверить"}</Button>
          </div>
        </form>

        <aside className="app-card bg-accent/35 p-5 sm:p-6">
          <div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4 text-primary" />Как агент обрабатывает почту</div>
          <ol className="mt-5 grid gap-4 text-sm leading-6 text-muted-foreground">
            <li><span className="font-medium text-foreground">1. Только новые входящие.</span><br />Письмо получает уникальный идентификатор и не обрабатывается повторно.</li>
            <li><span className="font-medium text-foreground">2. Сначала фильтр.</span><br />Реклама и рассылки пропускаются, неоднозначный текст попадает на проверку.</li>
            <li><span className="font-medium text-foreground">3. Затем черновик.</span><br />Дополнения меняют только заказы со статусом «Требует внимания».</li>
            <li><span className="font-medium text-foreground">4. Решение за менеджером.</span><br />Почтовый агент никогда сам не подтверждает заказ.</li>
          </ol>
          <p className="mt-5 border-t border-border pt-4 text-xs leading-5 text-muted-foreground">Пароль хранится на сервере в зашифрованном виде и не возвращается в браузер. Ручное добавление писем по-прежнему доступно кнопкой «Новое письмо».</p>
        </aside>
      </div>

      <div className="mt-9">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div><h2 className="text-xl font-semibold tracking-[-0.02em]">Журнал входящих</h2><p className="mt-1 text-sm text-muted-foreground">Последние 100 писем, включая пропущенные и требующие проверки.</p></div>
          <div className="flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1 shadow-xs" role="group" aria-label="Фильтр журнала">
            {([
              ["all", `Все · ${messages.length}`],
              ["review", `Проверка · ${reviewCount}`],
              ["skipped", `Пропущено · ${skippedCount}`],
            ] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)} className={cn("min-h-9 rounded-lg px-3 text-sm font-medium transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring", filter === id ? "bg-primary text-primary-foreground shadow-xs" : "text-muted-foreground hover:bg-background hover:text-foreground")}>{label}</button>)}
          </div>
        </div>

        <div className="app-card mt-5 overflow-hidden px-5">
          {visibleMessages.length === 0 ? (
            <div className="border-b border-border py-12 text-center">
              {filter === "skipped" ? <MailX className="mx-auto size-6 text-muted-foreground" /> : <Eye className="mx-auto size-6 text-muted-foreground" />}
              <p className="mt-3 font-medium">{messages.length === 0 ? "Входящих пока не было" : "В этой категории писем нет"}</p>
              <p className="mt-1 text-sm text-muted-foreground">{mailbox ? "Нажмите «Проверить сейчас», чтобы получить новые письма." : "Подключите ящик или добавьте письмо вручную."}</p>
            </div>
          ) : visibleMessages.map((message) => (
            <article key={message.id} className="grid gap-3 border-b border-border py-5 last:border-b-0 lg:grid-cols-[minmax(0,1fr)_210px] lg:gap-6">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={cn("rounded-full px-2.5 py-1 text-xs font-medium", statusClasses[message.status])}>{statusLabels[message.status]}</span>
                  <span className="text-xs text-muted-foreground">{categoryLabels[message.category]} · уверенность {Math.round(message.confidence * 100)}%</span>
                </div>
                <h3 className="mt-3 break-words font-medium">{message.subject}</h3>
                <p className="mt-1 break-all text-xs text-muted-foreground">{message.sender} · {dateTimeRu(message.receivedAt)}</p>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">{message.reason}</p>
                {message.body && <details className="mt-3 text-sm"><summary className="min-h-11 cursor-pointer py-2 font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">Показать текст письма</summary><p className="max-w-3xl whitespace-pre-wrap break-words border-l-2 border-border pl-4 leading-6 text-muted-foreground">{message.body}</p></details>}
              </div>
              <div className="flex items-start lg:justify-end">
                {message.orderId && <Button variant="outline" size="sm" onClick={() => onOpenOrder(message.orderId!)}>{message.orderNumber || "Заказ"}<ArrowRight /></Button>}
              </div>
            </article>
          ))}
        </div>
      </div>

      <AlertDialog open={disconnectOpen} onOpenChange={(open) => { if (!disconnect.isPending) setDisconnectOpen(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Отключить почтовый ящик?</AlertDialogTitle>
            <AlertDialogDescription className="leading-6">Автоматическая проверка остановится, а сохранённый пароль будет удалён. Журнал входящих, заказы и ручной ввод писем сохранятся.</AlertDialogDescription>
          </AlertDialogHeader>
          {disconnect.isError && <p role="alert" className="text-sm text-destructive">{disconnect.error.message}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={disconnect.isPending}>Отмена</AlertDialogCancel>
            <AlertDialogAction disabled={disconnect.isPending} onClick={(event) => { event.preventDefault(); disconnect.mutate(); }} className="bg-destructive text-white hover:bg-destructive/90">{disconnect.isPending && <LoaderCircle className="animate-spin" />}Отключить</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}


export function MailView({ onOpenOrder }: Props) {
  const state = trpc.mail.state.useQuery(undefined, { refetchOnWindowFocus: false });

  if (state.isLoading) {
    return <div className="flex min-h-[60dvh] items-center justify-center gap-3 text-sm text-muted-foreground" role="status"><LoaderCircle className="animate-spin" />Загружаем настройки и журнал почты…</div>;
  }

  if (state.isError) {
    return (
      <div className="mx-auto max-w-lg px-5 py-20 text-center" role="alert">
        <h1 className="text-xl font-semibold">Не удалось загрузить почтовый раздел</h1>
        <p className="mt-3 text-sm leading-6 text-muted-foreground">{state.error.message}</p>
        <Button className="mt-5" onClick={() => state.refetch()}>Повторить загрузку</Button>
      </div>
    );
  }

  const mailbox = state.data?.mailbox ?? null;
  const formKey = mailbox
    ? [mailbox.id, mailbox.email, mailbox.host, mailbox.port, mailbox.secure, mailbox.autoSync].join(":")
    : "disconnected";
  return (
    <MailContent
      key={formKey}
      mailbox={mailbox}
      messages={state.data?.messages ?? []}
      onOpenOrder={onOpenOrder}
      refresh={() => void state.refetch()}
      isFetching={state.isFetching}
    />
  );
}
