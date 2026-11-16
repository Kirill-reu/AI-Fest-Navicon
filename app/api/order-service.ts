import { and, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import type {
  EditableOrderInput,
  EmailExtraction,
  OrderDTO,
  OrderHistoryEntry,
  OrderStatus,
  SeedEmail,
  WorkspaceData,
} from "@contracts/types";
import { emails, orders } from "@db/schema";
import { extractEmail } from "./ai/extract-email";
import {
  editableToOrderData,
  newOrderData,
  resolveClient,
  validateOrder,
} from "./order-engine";
import { getDb } from "./queries/connection";
import { getReferenceData } from "./reference-service";

function statusFor(data: ReturnType<typeof validateOrder>): OrderStatus {
  return data.issues.some((item) => item.severity === "blocker") ? "needs_attention" : "ready";
}

function actionSummary(extraction: EmailExtraction, isNew: boolean, manuallyLinked = false) {
  if (extraction.action === "cancellation") return "Заказ отменён по письму клиента";
  if (isNew) return "Создан черновик заказа из письма";
  const summary = extraction.action === "clarification"
    ? "Дополнены данные существующего заказа"
    : extraction.items.length > 0 ? "Сохранена новая редакция состава заказа" : "Обновлены условия заказа";
  return manuallyLinked ? `${summary}; заказ выбран менеджером` : summary;
}

function toEditable(data: OrderDTO["current"]): EditableOrderInput {
  return {
    clientCode: data.clientCode,
    senderVerified: data.senderVerified,
    orderNumber: data.orderNumber,
    customerOrderNumber: data.customerOrderNumber,
    items: data.items.map(({ rawDescription, productCode, candidateProductCodes, quantity, unit, note }) => ({
      rawDescription, productCode, candidateProductCodes, quantity, unit, note,
    })),
    addressType: data.addressType,
    addressText: data.addressText,
    addressApproved: data.addressApproved,
    deliveryDate: data.deliveryDate,
  };
}

function toDto(row: typeof orders.$inferSelect): OrderDTO {
  return {
    id: row.id,
    orderKey: row.orderKey,
    status: row.status,
    version: row.version,
    current: row.current,
    history: row.history,
    sourceEmailIds: row.sourceEmailIds,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function getOrder(id: number) {
  const row = await getDb().query.orders.findFirst({ where: eq(orders.id, id) });
  if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "Заказ не найден" });
  return row;
}

interface ProcessOptions {
  targetOrderId?: number;
  forceNew?: boolean;
  /** Mailbox automation must not create a duplicate when a reply cannot be linked. */
  expectedExisting?: boolean;
  /** Mailbox automation may change only drafts that still require attention. */
  onlyNeedsAttention?: boolean;
}

export async function processIncomingEmail(
  email: SeedEmail,
  suppliedExtraction?: EmailExtraction,
  options: ProcessOptions = {},
) {
  const db = getDb();
  let targetedOrder: typeof orders.$inferSelect | undefined;
  if (options.targetOrderId !== undefined) {
    targetedOrder = await db.query.orders.findFirst({ where: eq(orders.id, options.targetOrderId) });
    if (!targetedOrder) throw new TRPCError({ code: "NOT_FOUND", message: "Выбранный заказ не найден" });
    if (targetedOrder.status !== "needs_attention") {
      throw new TRPCError({ code: "CONFLICT", message: "Письмо можно связать только с заказом, который требует внимания" });
    }
  }

  const references = await getReferenceData();
  const extraction = suppliedExtraction ?? await extractEmail(email, references);
  const client = targetedOrder
    ? references.clients.find((item) => item.code === targetedOrder.current.clientCode) ?? null
    : resolveClient(email.sender, extraction, references.clients);
  const candidateNumber = extraction.orderNumber ?? extraction.bodyOrderNumber ?? extraction.subjectOrderNumber;
  const baseKey = `${client?.code ?? "UNKNOWN"}|${candidateNumber ?? "AUTO"}`;
  let existing = targetedOrder;
  if (!existing && !options.forceNew && candidateNumber && !extraction.separateNewOrder) {
    existing = await db.query.orders.findFirst({ where: eq(orders.orderKey, baseKey) });
  }
  if (options.expectedExisting && !existing) {
    throw new TRPCError({ code: "CONFLICT", message: "Не удалось однозначно связать ответ с открытым заказом; нужна ручная проверка" });
  }
  if (existing && options.onlyNeedsAttention && existing.status !== "needs_attention") {
    throw new TRPCError({ code: "CONFLICT", message: "Автоматическое изменение разрешено только для заказа, который требует внимания" });
  }

  const insertedEmail = await db.insert(emails).values({
    externalId: email.externalId,
    receivedAt: email.receivedAt,
    sender: email.sender,
    subject: email.subject,
    body: email.body,
    extraction,
  }).$returningId();
  const emailId = insertedEmail[0].id;

  let orderId: number;
  if (existing) {
    orderId = existing.id;
    let current = existing.current;
    const linkedNumberMismatch = Boolean(
      targetedOrder && candidateNumber && current.customerOrderNumber
      && candidateNumber.trim().toLowerCase() !== current.customerOrderNumber.trim().toLowerCase(),
    );
    if (extraction.action === "cancellation") {
      current = validateOrder({
        ...current,
        latestReceivedAt: email.receivedAt,
        lastAction: extraction.action,
        lastRationale: extraction.rationale,
      }, references);
    } else {
      const editable = toEditable(current);
      editable.clientCode = targetedOrder ? current.clientCode : client?.code ?? current.clientCode;
      editable.senderVerified = targetedOrder
        ? Boolean(client && client.email.toLowerCase() === email.sender.toLowerCase())
        : Boolean(client && client.email.toLowerCase() === email.sender.toLowerCase()) || current.senderVerified;
      editable.orderNumber = current.orderNumber;
      editable.customerOrderNumber = targetedOrder ? current.customerOrderNumber : candidateNumber ?? current.customerOrderNumber;
      if (extraction.items.length > 0) editable.items = extraction.items;
      if (extraction.addressType !== "missing") {
        if (current.addressType !== extraction.addressType || current.addressText !== extraction.addressText) editable.addressApproved = false;
        editable.addressType = extraction.addressType;
        editable.addressText = extraction.addressText;
      }
      if (extraction.deliveryDate) editable.deliveryDate = extraction.deliveryDate;
      current = editableToOrderData(editable, email.receivedAt, extraction.action, extraction.rationale, references);
      current.orderNumberConflict = Boolean(
        current.orderNumberConflict || linkedNumberMismatch ||
        (extraction.subjectOrderNumber && extraction.bodyOrderNumber && extraction.subjectOrderNumber !== extraction.bodyOrderNumber),
      );
      current = validateOrder(current, references);
    }
    const status: OrderStatus = extraction.action === "cancellation" ? "cancelled" : statusFor(current);
    const version = existing.version + 1;
    const historyEntry: OrderHistoryEntry = {
      version,
      emailExternalId: email.externalId,
      receivedAt: email.receivedAt,
      action: extraction.action,
      summary: actionSummary(extraction, false, Boolean(targetedOrder)),
    };
    await db.update(orders).set({
      current,
      status,
      version,
      history: [...existing.history, historyEntry],
      sourceEmailIds: [...new Set([...existing.sourceEmailIds, email.externalId])],
      updatedAt: new Date(),
    }).where(eq(orders.id, orderId));
  } else {
    const generatedNumber = `ВН-${email.externalId.replace(/\D/g, "") || Date.now().toString().slice(-6)}`;
    const current = newOrderData(email, extraction, client, generatedNumber, references);
    const status: OrderStatus = extraction.action === "cancellation" ? "cancelled" : statusFor(current);
    const orderKey = !options.forceNew && candidateNumber && !extraction.separateNewOrder ? baseKey : `${baseKey}|${email.externalId}`;
    const insertedOrder = await db.insert(orders).values({
      orderKey,
      status,
      version: 1,
      current,
      history: [{ version: 1, emailExternalId: email.externalId, receivedAt: email.receivedAt, action: extraction.action, summary: actionSummary(extraction, true) }],
      sourceEmailIds: [email.externalId],
    }).$returningId();
    orderId = insertedOrder[0].id;
  }

  await db.update(emails).set({ orderId }).where(eq(emails.id, emailId));
  return toDto(await getOrder(orderId));
}

export async function getWorkspace(): Promise<WorkspaceData> {
  const db = getDb();
  const [orderRows, emailRows] = await Promise.all([
    db.select().from(orders),
    db.select().from(emails),
  ]);
  const orderDtos = orderRows.map(toDto).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return {
    orders: orderDtos,
    emails: emailRows.map((row) => ({
      id: row.id,
      externalId: row.externalId,
      receivedAt: row.receivedAt,
      sender: row.sender,
      subject: row.subject,
      body: row.body,
      orderId: row.orderId,
      extraction: row.extraction,
    })).sort((a, b) => a.receivedAt.localeCompare(b.receivedAt)),
    stats: {
      emails: emailRows.length,
      orders: orderRows.length,
      attention: orderRows.filter((row) => row.status === "needs_attention").length,
      ready: orderRows.filter((row) => row.status === "ready").length,
      confirmed: orderRows.filter((row) => row.status === "confirmed").length,
    },
  };
}

export async function updateOrder(id: number, input: EditableOrderInput) {
  const existing = await getOrder(id);
  const references = await getReferenceData();
  const current = editableToOrderData(input, existing.current.latestReceivedAt, "update", "Отредактировано менеджером", references);
  const version = existing.version + 1;
  const history: OrderHistoryEntry[] = [...existing.history, {
    version,
    emailExternalId: "Ручная правка",
    receivedAt: new Date().toISOString(),
    action: "edited",
    summary: "Менеджер изменил и перепроверил заказ",
  }];
  await getDb().update(orders).set({
    current,
    status: existing.status === "cancelled" ? "cancelled" : statusFor(current),
    version,
    history,
    updatedAt: new Date(),
  }).where(eq(orders.id, id));
  return toDto(await getOrder(id));
}

export async function confirmOrder(id: number) {
  const existing = await getOrder(id);
  if (existing.status === "cancelled") throw new TRPCError({ code: "CONFLICT", message: "Отменённый заказ нельзя подтвердить" });
  const references = await getReferenceData();
  const current = validateOrder(existing.current, references);
  const blockers = current.issues.filter((item) => item.severity === "blocker");
  if (blockers.length > 0) {
    throw new TRPCError({ code: "CONFLICT", message: `Сначала устраните блокирующие замечания: ${blockers.map((item) => item.title).join(", ")}` });
  }
  await getDb().update(orders).set({
    current,
    status: "confirmed",
    history: [...existing.history, {
      version: existing.version,
      emailExternalId: "Менеджер",
      receivedAt: new Date().toISOString(),
      action: "confirmed",
      summary: "Заказ подтверждён и разрешён к выгрузке на склад",
    }],
    updatedAt: new Date(),
  }).where(eq(orders.id, id));
  return toDto(await getOrder(id));
}

export async function seedAcceptedOrders() {
  const db = getDb();
  const references = await getReferenceData();
  const accepted = [
    { clientCode: "C01", number: "A-17", productCode: "P01", quantity: 10, unit: "пачка", at: "2026-11-16T08:20" },
    { clientCode: "C02", number: "B-88", productCode: "P07", quantity: 4, unit: "канистра", at: "2026-11-16T08:35" },
  ];
  for (const item of accepted) {
    const orderKey = `${item.clientCode}|${item.number}`;
    const found = await db.query.orders.findFirst({ where: eq(orders.orderKey, orderKey) });
    if (found) continue;
    const client = references.clients.find((c) => c.code === item.clientCode)!;
    const product = references.products.find((p) => p.code === item.productCode)!;
    const current = editableToOrderData({
      clientCode: client.code,
      senderVerified: true,
      orderNumber: item.number,
      customerOrderNumber: item.number,
      items: [{ rawDescription: product.name, productCode: product.code, candidateProductCodes: [], quantity: item.quantity, unit: item.unit }],
      addressType: "contract",
      addressText: "договорной адрес",
      addressApproved: true,
      deliveryDate: "2026-11-17",
    }, item.at, "update", "Ранее принятый заказ из карточки клиента", references);
    await db.insert(orders).values({
      orderKey,
      status: "confirmed",
      version: 1,
      current,
      history: [{ version: 1, emailExternalId: "Карточка клиента", receivedAt: item.at, action: "confirmed", summary: `Заказ принят до текущей переписки в ${item.at.slice(11)}` }],
      sourceEmailIds: [],
    });
  }
}

/** Freeze legacy confirmed-order catalogue values before a catalogue edit. */
export async function preserveConfirmedOrderSnapshots() {
  const db = getDb();
  const references = await getReferenceData();
  const rows = await db.select().from(orders).where(eq(orders.status, "confirmed"));
  for (const row of rows) {
    let changed = false;
    const items = row.current.items.map((item) => {
      const product = references.products.find((candidate) => candidate.code === item.productCode);
      if (!product || (item.unitPrice !== undefined && item.productName && item.baseUnit)) return item;
      changed = true;
      return {
        ...item,
        productName: item.productName ?? product.name,
        baseUnit: item.baseUnit ?? product.baseUnit,
        unitPrice: item.unitPrice ?? product.price,
      };
    });
    if (changed) {
      await db.update(orders).set({ current: { ...row.current, items }, updatedAt: row.updatedAt }).where(eq(orders.id, row.id));
    }
  }
}

export async function revalidateAllOrders() {
  const db = getDb();
  const references = await getReferenceData();
  const rows = await db.select().from(orders);
  for (const row of rows) {
    if (row.status === "confirmed" || row.status === "cancelled") continue;
    const current = validateOrder(row.current, references);
    await db.update(orders).set({ current, status: statusFor(current), updatedAt: new Date() }).where(eq(orders.id, row.id));
  }
}

export async function findOrderByExternalEmail(externalId: string) {
  const row = await getDb().query.emails.findFirst({ where: and(eq(emails.externalId, externalId)) });
  return row?.orderId ?? null;
}
