import { desc, eq, inArray } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import type {
  MailMessageDTO,
  MailboxCategory,
  MailboxView,
  MailMessageStatus,
  SeedEmail,
} from "@contracts/types";
import { mailboxes, mailMessages, orders } from "@db/schema";
import { log } from "../lib/logger";
import { processIncomingEmail } from "../order-service";
import { getDb } from "../queries/connection";
import { classifyMailboxEmail } from "./classify-email";
import { decryptMailboxPassword, encryptMailboxPassword } from "./crypto";

const CONFIDENCE_THRESHOLD = 0.75;
const MAX_MESSAGES_PER_SYNC = 20;
const MAX_SOURCE_BYTES = 2 * 1024 * 1024;
const MAX_BODY_CHARS = 20_000;
const AUTO_SYNC_INTERVAL_MS = 5 * 60 * 1000;

type MailboxRow = typeof mailboxes.$inferSelect;
type MailMessageRow = typeof mailMessages.$inferSelect;

export interface MailboxSettingsInput {
  email: string;
  host: string;
  port: number;
  secure: boolean;
  password?: string;
  autoSync: boolean;
}

export interface MailboxSyncResult {
  found: number;
  processed: number;
  skipped: number;
  review: number;
  errors: number;
}

interface JournalEntry {
  mailboxId: number;
  externalId: string;
  sender: string;
  subject: string;
  body: string;
  receivedAt: string;
  category: MailboxCategory;
  confidence: number;
  status: MailMessageStatus;
  reason: string;
  orderId?: number | null;
  error?: string | null;
}

const activeSyncs = new Set<number>();
let automaticSyncRunning = false;

function mailboxView(row: MailboxRow): MailboxView {
  return {
    id: row.id,
    email: row.email,
    host: row.host,
    port: row.port,
    secure: row.secure,
    autoSync: row.autoSync,
    lastSyncAt: row.lastSyncAt,
    lastError: row.lastError,
    passwordConfigured: Boolean(row.passwordCiphertext),
  };
}

async function currentMailbox() {
  return getDb().query.mailboxes.findFirst({ orderBy: [mailboxes.id] });
}

async function requireMailbox(id?: number) {
  const db = getDb();
  const row = id === undefined
    ? await currentMailbox()
    : await db.query.mailboxes.findFirst({ where: eq(mailboxes.id, id) });
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Почтовый ящик не подключён" });
  return row;
}

function messageDto(row: MailMessageRow, orderNumber: string | null): MailMessageDTO {
  return {
    id: row.id,
    externalId: row.externalId,
    sender: row.sender,
    subject: row.subject,
    body: row.body,
    receivedAt: row.receivedAt,
    category: row.category,
    confidence: row.confidence,
    status: row.status,
    reason: row.reason,
    orderId: row.orderId,
    orderNumber,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function getMailState() {
  const db = getDb();
  const mailbox = await currentMailbox();
  const rows = await db.select().from(mailMessages).orderBy(desc(mailMessages.createdAt)).limit(100);
  const orderIds = [...new Set(rows.map((row) => row.orderId).filter((id): id is number => id !== null))];
  const orderRows = orderIds.length > 0
    ? await db.select().from(orders).where(inArray(orders.id, orderIds))
    : [];
  const orderNumbers = new Map(orderRows.map((row) => [row.id, row.current.orderNumber]));
  return {
    mailbox: mailbox ? mailboxView(mailbox) : null,
    messages: rows.map((row) => messageDto(row, row.orderId ? orderNumbers.get(row.orderId) ?? null : null)),
  };
}

function imapClient(row: Pick<MailboxRow, "email" | "host" | "port" | "secure">, password: string) {
  return new ImapFlow({
    host: row.host,
    port: row.port,
    secure: row.secure,
    auth: { user: row.email, pass: password },
    logger: false,
    disableAutoIdle: true,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 45_000,
    tls: { servername: row.host },
  });
}

function connectionError(error: unknown) {
  const candidate = error as { code?: unknown; authenticationFailed?: unknown; message?: unknown };
  const code = String(candidate?.code ?? "").toUpperCase();
  const message = String(candidate?.message ?? "").toUpperCase();
  if (candidate?.authenticationFailed === true || code.includes("AUTH") || message.includes("AUTHENTICATIONFAILED")) {
    return "Сервер отклонил логин или пароль приложения. Проверьте настройки почты.";
  }
  if (code === "ENOTFOUND" || code === "EAI_AGAIN") return "IMAP-сервер не найден. Проверьте адрес сервера.";
  if (["ETIMEDOUT", "ECONNREFUSED", "ECONNRESET", "EHOSTUNREACH"].includes(code)) {
    return "Не удалось связаться с IMAP-сервером. Проверьте адрес, порт и доступность сети.";
  }
  if (code.includes("CERT") || code.includes("SSL") || message.includes("CERTIFICATE")) {
    return "Не удалось проверить TLS-сертификат почтового сервера.";
  }
  return "IMAP-сервер не принял подключение. Проверьте адрес, порт, шифрование и пароль приложения.";
}

async function testConnection(row: Pick<MailboxRow, "email" | "host" | "port" | "secure">, password: string) {
  const client = imapClient(row, password);
  let lock: Awaited<ReturnType<ImapFlow["getMailboxLock"]>> | undefined;
  try {
    await client.connect();
    lock = await client.getMailboxLock("INBOX");
  } catch (error) {
    throw new Error(connectionError(error));
  } finally {
    lock?.release();
    if (client.usable) await client.logout().catch(() => undefined);
  }
}

export async function saveMailbox(input: MailboxSettingsInput) {
  const db = getDb();
  const existing = await currentMailbox();
  const password = input.password?.trim()
    ? input.password
    : existing
      ? decryptMailboxPassword(existing.passwordCiphertext)
      : null;
  if (!password) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "Введите пароль приложения для почтового ящика" });
  }
  const settings = {
    email: input.email.trim().toLowerCase(),
    host: input.host.trim().toLowerCase(),
    port: input.port,
    secure: input.secure,
    autoSync: input.autoSync,
  };
  await testConnection(settings, password);
  const values = {
    ...settings,
    passwordCiphertext: input.password?.trim()
      ? encryptMailboxPassword(input.password)
      : existing!.passwordCiphertext,
    lastError: null,
    updatedAt: new Date(),
  };
  if (existing) {
    await db.update(mailboxes).set(values).where(eq(mailboxes.id, existing.id));
    return mailboxView((await requireMailbox(existing.id)));
  }
  const [{ id }] = await db.insert(mailboxes).values(values).$returningId();
  return mailboxView(await requireMailbox(id));
}

export async function setMailboxAutoSync(enabled: boolean) {
  const mailbox = await requireMailbox();
  await getDb().update(mailboxes).set({ autoSync: enabled, updatedAt: new Date() }).where(eq(mailboxes.id, mailbox.id));
  return mailboxView(await requireMailbox(mailbox.id));
}

export async function disconnectMailbox() {
  const mailbox = await requireMailbox();
  await getDb().delete(mailboxes).where(eq(mailboxes.id, mailbox.id));
  return { ok: true };
}

function externalIdFor(mailboxId: number, uid: number) {
  return `IMAP-${mailboxId}-${uid}`;
}

function normalizeText(value: string) {
  return value.replace(/\r\n/g, "\n").split("\u0000").join("").trim().slice(0, MAX_BODY_CHARS);
}

async function insertJournal(entry: JournalEntry) {
  await getDb().insert(mailMessages).values(entry);
}

function increment(result: MailboxSyncResult, status: MailMessageStatus) {
  if (status === "processed") result.processed += 1;
  else if (status === "skipped") result.skipped += 1;
  else if (status === "review") result.review += 1;
  else result.errors += 1;
}

/**
 * Classifies and routes one normalized message. Kept separate from IMAP so the
 * exact same filtering path can be verified without an external mail account.
 */
export async function handleMailboxEmail(mailboxId: number, email: SeedEmail): Promise<MailMessageDTO> {
  const db = getDb();
  const duplicate = await db.query.mailMessages.findFirst({ where: eq(mailMessages.externalId, email.externalId) });
  if (duplicate) {
    const order = duplicate.orderId ? await db.query.orders.findFirst({ where: eq(orders.id, duplicate.orderId) }) : null;
    return messageDto(duplicate, order?.current.orderNumber ?? null);
  }

  const base = {
    mailboxId,
    externalId: email.externalId,
    sender: email.sender.slice(0, 320),
    subject: email.subject.slice(0, 500),
    body: email.body,
    receivedAt: email.receivedAt,
  };

  let classification;
  try {
    classification = await classifyMailboxEmail(email);
  } catch (error) {
    const reason = error instanceof Error && error.name === "AiUnavailable"
      ? "Лимит ИИ-запросов исчерпан. Письмо не обработано; проверьте его вручную после пополнения лимита."
      : "Не удалось классифицировать письмо. Заказ не создавался; проверьте письмо вручную.";
    const entry: JournalEntry = { ...base, category: "uncertain", confidence: 0, status: "error", reason, error: reason };
    await insertJournal(entry);
    const row = await db.query.mailMessages.findFirst({ where: eq(mailMessages.externalId, email.externalId) });
    return messageDto(row!, null);
  }

  const baseClassified = { ...base, category: classification.category, confidence: classification.confidence };
  if (classification.category === "not_order" && classification.confidence >= CONFIDENCE_THRESHOLD) {
    const entry: JournalEntry = { ...baseClassified, status: "skipped", reason: classification.rationale };
    await insertJournal(entry);
  } else if (classification.category === "uncertain" || classification.confidence < CONFIDENCE_THRESHOLD) {
    const entry: JournalEntry = {
      ...baseClassified,
      status: "review",
      reason: `Нужна ручная проверка: ${classification.rationale}`,
    };
    await insertJournal(entry);
  } else {
    try {
      const isReply = classification.category !== "new_order";
      const order = await processIncomingEmail(email, undefined, {
        expectedExisting: isReply,
        onlyNeedsAttention: true,
      });
      const entry: JournalEntry = {
        ...baseClassified,
        status: "processed",
        reason: classification.rationale,
        orderId: order.id,
      };
      await insertJournal(entry);
      const row = await db.query.mailMessages.findFirst({ where: eq(mailMessages.externalId, email.externalId) });
      return messageDto(row!, order.current.orderNumber);
    } catch (error) {
      const isAmbiguousLink = error instanceof TRPCError && error.code === "CONFLICT";
      const reason = isAmbiguousLink
        ? error.message
        : "Письмо относится к заказам, но обработать его не удалось. Проверьте запись и повторите синхронизацию.";
      const entry: JournalEntry = {
        ...baseClassified,
        status: isAmbiguousLink ? "review" : "error",
        reason,
        error: isAmbiguousLink ? null : reason,
      };
      await insertJournal(entry);
    }
  }

  const row = await db.query.mailMessages.findFirst({ where: eq(mailMessages.externalId, email.externalId) });
  const order = row?.orderId ? await db.query.orders.findFirst({ where: eq(orders.id, row.orderId) }) : null;
  return messageDto(row!, order?.current.orderNumber ?? null);
}

async function recordUnreadableMessage(mailboxId: number, uid: number, reason: string) {
  const externalId = externalIdFor(mailboxId, uid);
  const existing = await getDb().query.mailMessages.findFirst({ where: eq(mailMessages.externalId, externalId) });
  if (existing) return messageDto(existing, null);
  const entry: JournalEntry = {
    mailboxId,
    externalId,
    sender: "unknown@invalid.local",
    subject: `IMAP UID ${uid}`,
    body: "",
    receivedAt: new Date().toISOString(),
    category: "uncertain",
    confidence: 0,
    status: "error",
    reason,
    error: reason,
  };
  await insertJournal(entry);
  const row = await getDb().query.mailMessages.findFirst({ where: eq(mailMessages.externalId, externalId) });
  return messageDto(row!, null);
}

export async function syncMailbox(id?: number): Promise<MailboxSyncResult> {
  const mailbox = await requireMailbox(id);
  if (activeSyncs.has(mailbox.id)) {
    throw new TRPCError({ code: "CONFLICT", message: "Проверка этого ящика уже выполняется" });
  }
  activeSyncs.add(mailbox.id);
  const result: MailboxSyncResult = { found: 0, processed: 0, skipped: 0, review: 0, errors: 0 };
  const client = imapClient(mailbox, decryptMailboxPassword(mailbox.passwordCiphertext));
  let lock: Awaited<ReturnType<ImapFlow["getMailboxLock"]>> | undefined;
  try {
    await client.connect();
    lock = await client.getMailboxLock("INBOX");
    const found = await client.search({ seen: false }, { uid: true });
    const uids = (found || []).slice(0, MAX_MESSAGES_PER_SYNC);
    result.found = uids.length;

    for (const uid of uids) {
      const externalId = externalIdFor(mailbox.id, uid);
      const duplicate = await getDb().query.mailMessages.findFirst({ where: eq(mailMessages.externalId, externalId) });
      if (duplicate) {
        await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
        increment(result, duplicate.status);
        continue;
      }

      let journal: MailMessageDTO;
      try {
        const fetched = await client.fetchOne(String(uid), {
          source: { maxLength: MAX_SOURCE_BYTES },
          envelope: true,
          internalDate: true,
        }, { uid: true });
        if (fetched === false || !fetched.source) throw new Error("Почтовый сервер не вернул содержимое письма");
        const parsed = await simpleParser(fetched.source);
        const sender = parsed.from?.value.find((item) => item.address)?.address;
        const body = normalizeText(parsed.text ?? "");
        if (!sender || !body) {
          journal = await recordUnreadableMessage(
            mailbox.id,
            uid,
            !sender ? "В письме не указан отправитель. Заказ не создавался." : "В письме нет текстового содержимого. Заказ не создавался.",
          );
        } else {
          const receivedAt = parsed.date && !Number.isNaN(parsed.date.getTime()) ? parsed.date : new Date();
          journal = await handleMailboxEmail(mailbox.id, {
            externalId,
            sender,
            subject: parsed.subject?.trim() || "Без темы",
            body,
            receivedAt: receivedAt.toISOString(),
          });
        }
      } catch (error) {
        // Database failures must leave the message unread so a retry is possible.
        if (error instanceof TRPCError || (error as { code?: string })?.code?.startsWith?.("ER_")) throw error;
        journal = await recordUnreadableMessage(mailbox.id, uid, "Не удалось прочитать MIME-письмо. Заказ не создавался; требуется проверка.");
      }
      await client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true });
      increment(result, journal.status);
    }

    await getDb().update(mailboxes).set({
      lastSyncAt: new Date().toISOString(),
      lastError: null,
      updatedAt: new Date(),
    }).where(eq(mailboxes.id, mailbox.id));
    return result;
  } catch (error) {
    const reason = connectionError(error);
    await getDb().update(mailboxes).set({
      lastSyncAt: new Date().toISOString(),
      lastError: reason,
      updatedAt: new Date(),
    }).where(eq(mailboxes.id, mailbox.id));
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({ code: "BAD_REQUEST", message: reason });
  } finally {
    lock?.release();
    if (client.usable) await client.logout().catch(() => undefined);
    activeSyncs.delete(mailbox.id);
  }
}

async function syncAutomaticMailboxes() {
  if (automaticSyncRunning) return;
  automaticSyncRunning = true;
  try {
    const rows = await getDb().select().from(mailboxes).where(eq(mailboxes.autoSync, true));
    const threshold = Date.now() - AUTO_SYNC_INTERVAL_MS;
    for (const row of rows) {
      if (row.lastSyncAt && Date.parse(row.lastSyncAt) > threshold) continue;
      try {
        await syncMailbox(row.id);
      } catch (error) {
        log.error("Automatic mailbox sync failed", {
          mailboxId: row.id,
          error: error instanceof Error ? error.message : "Unknown mailbox sync error",
        });
      }
    }
  } finally {
    automaticSyncRunning = false;
  }
}

const schedulerGlobal = globalThis as typeof globalThis & { __orderPilotMailScheduler?: ReturnType<typeof setInterval> };

export function startMailboxScheduler() {
  if (schedulerGlobal.__orderPilotMailScheduler) return;
  schedulerGlobal.__orderPilotMailScheduler = setInterval(() => {
    void syncAutomaticMailboxes();
  }, 60_000);
  schedulerGlobal.__orderPilotMailScheduler.unref();
  const initial = setTimeout(() => void syncAutomaticMailboxes(), 15_000);
  initial.unref();
}

