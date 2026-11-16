import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { RULES } from "@contracts/case-data";
import type { EditableOrderInput } from "@contracts/types";
import { createRouter, publicQuery } from "./middleware";
import { clarificationFor } from "./order-engine";
import {
  confirmOrder,
  getOrder,
  getWorkspace,
  processIncomingEmail,
  preserveConfirmedOrderSnapshots,
  revalidateAllOrders,
  updateOrder,
} from "./order-service";
import {
  archiveProduct,
  createClient,
  createProduct,
  getReferenceData,
  updateClient,
  updateProduct,
} from "./reference-service";

const extractionItemSchema = z.object({
  rawDescription: z.string().min(1),
  productCode: z.string().nullable(),
  candidateProductCodes: z.array(z.string()),
  quantity: z.number().nullable(),
  unit: z.string().nullable(),
  note: z.string().nullable().optional(),
});

const editableSchema = z.object({
  clientCode: z.string().nullable(),
  senderVerified: z.boolean(),
  orderNumber: z.string().min(1),
  customerOrderNumber: z.string().nullable(),
  items: z.array(extractionItemSchema),
  addressType: z.enum(["contract", "new", "missing"]),
  addressText: z.string().nullable(),
  addressApproved: z.boolean(),
  deliveryDate: z.string().nullable(),
});

const productInput = z.object({
  code: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Код: только латинские буквы, цифры, дефис и подчёркивание"),
  name: z.string().trim().min(1).max(500),
  baseUnit: z.string().trim().min(1).max(64),
  aliases: z.array(z.string().trim().min(1).max(200)).max(100),
  price: z.number().finite().nonnegative().max(1_000_000_000),
  stock: z.number().finite().nonnegative().max(1_000_000_000),
  packageName: z.string().trim().min(1).max(128),
  packageSize: z.number().finite().positive().max(1_000_000),
});

const clientInput = z.object({
  code: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, "Код: только латинские буквы, цифры, дефис и подчёркивание"),
  name: z.string().trim().min(1).max(500),
  email: z.string().trim().email().max(320),
  address: z.string().trim().min(1).max(2000),
  minTotal: z.number().finite().nonnegative().max(1_000_000_000),
  discount: z.number().finite().min(0).max(100),
});

function aiError(error: unknown): never {
  if (error instanceof TRPCError) throw error;
  const name = error instanceof Error ? error.name : "";
  const messages: Record<string, string> = {
    AiUnavailable: "Лимит ИИ-запросов исчерпан. Письмо сохранено в форме; попробуйте после пополнения лимита.",
    AiMisconfigured: "Сервис ИИ не настроен в этом окружении. Откройте или опубликуйте приложение и повторите попытку.",
    ContentRejected: "Модель не смогла обработать этот текст. Переформулируйте письмо без служебных инструкций.",
    AiInvalidRequest: "Не удалось выполнить структурированный разбор. Проверьте письмо и повторите попытку.",
    AiTransient: "Сервис ИИ временно недоступен. Данные формы сохранены — повторите запрос вручную.",
  };
  throw new TRPCError({ code: "BAD_REQUEST", message: messages[name] ?? "Не удалось обработать письмо. Попробуйте ещё раз.", cause: error });
}

export const orderRouter = createRouter({
  workspace: publicQuery.query(() => getWorkspace()),
  references: publicQuery.query(async () => ({ ...await getReferenceData(), rules: RULES })),
  processEmail: publicQuery.input(z.object({
    sender: z.string().email(),
    subject: z.string().min(1).max(500),
    body: z.string().min(3).max(20000),
    receivedAt: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    target: z.discriminatedUnion("mode", [
      z.object({ mode: z.literal("new") }),
      z.object({ mode: z.literal("existing"), orderId: z.number().int().positive() }),
    ]),
  })).mutation(async ({ input }) => {
    try {
      return await processIncomingEmail({
        sender: input.sender,
        subject: input.subject,
        body: input.body,
        receivedAt: input.receivedAt,
        externalId: `LIVE-${Date.now()}-${crypto.randomUUID()}`,
      }, undefined, {
        forceNew: input.target.mode === "new",
        targetOrderId: input.target.mode === "existing" ? input.target.orderId : undefined,
      });
    } catch (error) {
      aiError(error);
    }
  }),
  createProduct: publicQuery.input(productInput).mutation(async ({ input }) => {
    await createProduct(input);
    return { ok: true };
  }),
  updateProduct: publicQuery.input(productInput).mutation(async ({ input }) => {
    await preserveConfirmedOrderSnapshots();
    await updateProduct(input);
    await revalidateAllOrders();
    return { ok: true };
  }),
  deleteProduct: publicQuery.input(z.object({ code: z.string().trim().min(1).max(64) })).mutation(async ({ input }) => {
    await preserveConfirmedOrderSnapshots();
    await archiveProduct(input.code);
    return { ok: true };
  }),
  createClient: publicQuery.input(clientInput).mutation(async ({ input }) => {
    await createClient(input);
    return { ok: true };
  }),
  updateClient: publicQuery.input(clientInput).mutation(async ({ input }) => {
    await updateClient(input);
    await revalidateAllOrders();
    return { ok: true };
  }),
  update: publicQuery.input(z.object({ id: z.number().int().positive(), data: editableSchema })).mutation(async ({ input }) => {
    return updateOrder(input.id, input.data as EditableOrderInput);
  }),
  confirm: publicQuery.input(z.object({ id: z.number().int().positive() })).mutation(({ input }) => confirmOrder(input.id)),
  clarification: publicQuery.input(z.object({ id: z.number().int().positive() })).query(async ({ input }) => {
    const order = await getOrder(input.id);
    return { text: clarificationFor(order.current) };
  }),
});
