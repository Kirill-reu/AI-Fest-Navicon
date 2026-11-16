import {
  bigint,
  boolean,
  double,
  int,
  json,
  mysqlTable,
  serial,
  text,
  timestamp,
  varchar,
} from "drizzle-orm/mysql-core";
import type { EmailExtraction, MailboxCategory, MailMessageStatus, OrderData, OrderHistoryEntry, OrderStatus } from "@contracts/types";

export const orders = mysqlTable("orders", {
  id: serial("id").primaryKey(),
  orderKey: varchar("order_key", { length: 255 }).notNull().unique(),
  status: varchar("status", { length: 32 }).$type<OrderStatus>().notNull(),
  version: int("version").notNull().default(1),
  current: json("current").$type<OrderData>().notNull(),
  history: json("history").$type<OrderHistoryEntry[]>().notNull(),
  sourceEmailIds: json("source_email_ids").$type<string[]>().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const products = mysqlTable("products", {
  code: varchar("code", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 500 }).notNull(),
  baseUnit: varchar("base_unit", { length: 64 }).notNull(),
  aliases: json("aliases").$type<string[]>().notNull(),
  price: double("price").notNull(),
  stock: double("stock").notNull(),
  packageName: varchar("package_name", { length: 128 }).notNull(),
  packageSize: double("package_size").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const clients = mysqlTable("clients", {
  code: varchar("code", { length: 64 }).primaryKey(),
  name: varchar("name", { length: 500 }).notNull(),
  email: varchar("email", { length: 320 }).notNull(),
  address: text("address").notNull(),
  minTotal: double("min_total").notNull(),
  discount: double("discount").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const mailboxes = mysqlTable("mailboxes", {
  id: serial("id").primaryKey(),
  email: varchar("email", { length: 320 }).notNull().unique(),
  host: varchar("host", { length: 255 }).notNull(),
  port: int("port").notNull().default(993),
  secure: boolean("secure").notNull().default(true),
  passwordCiphertext: text("password_ciphertext").notNull(),
  autoSync: boolean("auto_sync").notNull().default(false),
  lastSyncAt: varchar("last_sync_at", { length: 32 }),
  lastError: text("last_error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().onUpdateNow().notNull(),
});

export const mailMessages = mysqlTable("mail_messages", {
  id: serial("id").primaryKey(),
  mailboxId: bigint("mailbox_id", { mode: "number", unsigned: true }).notNull(),
  externalId: varchar("external_id", { length: 64 }).notNull().unique(),
  sender: varchar("sender", { length: 320 }).notNull(),
  subject: varchar("subject", { length: 500 }).notNull(),
  body: text("body").notNull(),
  receivedAt: varchar("received_at", { length: 32 }).notNull(),
  category: varchar("category", { length: 32 }).$type<MailboxCategory>().notNull(),
  confidence: double("confidence").notNull(),
  status: varchar("status", { length: 32 }).$type<MailMessageStatus>().notNull(),
  reason: text("reason").notNull(),
  orderId: bigint("order_id", { mode: "number", unsigned: true }),
  error: text("error"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const emails = mysqlTable("emails", {
  id: serial("id").primaryKey(),
  externalId: varchar("external_id", { length: 64 }).notNull().unique(),
  receivedAt: varchar("received_at", { length: 32 }).notNull(),
  sender: varchar("sender", { length: 320 }).notNull(),
  subject: varchar("subject", { length: 500 }).notNull(),
  body: text("body").notNull(),
  orderId: bigint("order_id", { mode: "number", unsigned: true }),
  extraction: json("extraction").$type<EmailExtraction>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
