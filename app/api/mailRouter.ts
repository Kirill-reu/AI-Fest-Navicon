import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { createRouter, publicQuery } from "./middleware";
import {
  disconnectMailbox,
  getMailState,
  saveMailbox,
  setMailboxAutoSync,
  syncMailbox,
} from "./mail/mailbox-service";

const mailboxInput = z.object({
  email: z.string().trim().email("Введите корректный адрес почты").max(320),
  host: z.string().trim().min(1, "Укажите IMAP-сервер").max(255).regex(/^[^\s/]+$/, "Укажите только адрес сервера, без протокола и пути"),
  port: z.number().int().min(1).max(65535),
  secure: z.boolean(),
  password: z.string().max(4096).optional(),
  autoSync: z.boolean(),
});

function mailboxError(error: unknown): never {
  if (error instanceof TRPCError) throw error;
  throw new TRPCError({
    code: "BAD_REQUEST",
    message: error instanceof Error ? error.message : "Не удалось сохранить настройки почты",
  });
}

export const mailRouter = createRouter({
  state: publicQuery.query(() => getMailState()),
  save: publicQuery.input(mailboxInput).mutation(async ({ input }) => {
    try {
      return await saveMailbox(input);
    } catch (error) {
      mailboxError(error);
    }
  }),
  setAutoSync: publicQuery.input(z.object({ enabled: z.boolean() })).mutation(({ input }) => setMailboxAutoSync(input.enabled)),
  sync: publicQuery.mutation(() => syncMailbox()),
  disconnect: publicQuery.mutation(() => disconnectMailbox()),
});
