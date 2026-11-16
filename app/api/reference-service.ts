import { and, asc, eq, ne } from "drizzle-orm";
import { CLIENTS, PRODUCTS } from "@contracts/case-data";
import type { Client, Product, ReferenceData } from "@contracts/types";
import { TRPCError } from "@trpc/server";
import { clients, products } from "@db/schema";
import { getDb } from "./queries/connection";

function cleanCode(value: string) {
  return value.trim().toUpperCase();
}

function cleanAliases(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))];
}

export async function ensureReferenceData() {
  const db = getDb();
  const existingProducts = await db.select({ code: products.code }).from(products).limit(1);
  if (existingProducts.length === 0) {
    for (const product of PRODUCTS) {
      await db.insert(products).values({ ...product, active: true }).onDuplicateKeyUpdate({
        set: { code: product.code },
      });
    }
  }
  const existingClients = await db.select({ code: clients.code }).from(clients).limit(1);
  if (existingClients.length === 0) {
    for (const client of CLIENTS) {
      await db.insert(clients).values({
        code: client.code,
        name: client.name,
        email: client.email,
        address: client.address,
        minTotal: client.minTotal,
        discount: client.discount,
      }).onDuplicateKeyUpdate({ set: { code: client.code } });
    }
  }
}

/** Includes archived products so historical order lines remain readable. */
export async function getReferenceData(): Promise<ReferenceData> {
  await ensureReferenceData();
  const db = getDb();
  const [productRows, clientRows] = await Promise.all([
    db.select().from(products).orderBy(asc(products.code)),
    db.select().from(clients).orderBy(asc(clients.code)),
  ]);
  return {
    products: productRows.map((row) => ({
      code: row.code,
      name: row.name,
      baseUnit: row.baseUnit,
      aliases: row.aliases,
      price: row.price,
      stock: row.stock,
      packageName: row.packageName,
      packageSize: row.packageSize,
      active: row.active,
    })),
    clients: clientRows.map((row) => ({
      code: row.code,
      name: row.name,
      email: row.email,
      address: row.address,
      minTotal: row.minTotal,
      discount: row.discount,
    })),
  };
}

export async function getActiveReferenceData(): Promise<ReferenceData> {
  const references = await getReferenceData();
  return {
    ...references,
    products: references.products.filter((product) => product.active !== false),
  };
}

export async function createProduct(input: Product) {
  await ensureReferenceData();
  const code = cleanCode(input.code);
  const existing = await getDb().query.products.findFirst({ where: eq(products.code, code) });
  if (existing) throw new TRPCError({ code: "CONFLICT", message: "Товар с таким кодом уже существует" });
  await getDb().insert(products).values({
    code,
    name: input.name.trim(),
    baseUnit: input.baseUnit.trim(),
    aliases: cleanAliases(input.aliases),
    price: input.price,
    stock: input.stock,
    packageName: input.packageName.trim(),
    packageSize: input.packageSize,
    active: true,
  });
}

export async function updateProduct(input: Product) {
  await ensureReferenceData();
  const code = cleanCode(input.code);
  const existing = await getDb().query.products.findFirst({ where: eq(products.code, code) });
  if (!existing || !existing.active) throw new TRPCError({ code: "NOT_FOUND", message: "Товар не найден в активном справочнике" });
  await getDb().update(products).set({
    name: input.name.trim(),
    baseUnit: input.baseUnit.trim(),
    aliases: cleanAliases(input.aliases),
    price: input.price,
    stock: input.stock,
    packageName: input.packageName.trim(),
    packageSize: input.packageSize,
  }).where(eq(products.code, code));
}

export async function archiveProduct(codeInput: string) {
  const code = cleanCode(codeInput);
  const existing = await getDb().query.products.findFirst({ where: eq(products.code, code) });
  if (!existing || !existing.active) throw new TRPCError({ code: "NOT_FOUND", message: "Товар не найден в активном справочнике" });
  await getDb().update(products).set({ active: false }).where(eq(products.code, code));
}

export async function createClient(input: Client) {
  await ensureReferenceData();
  const code = cleanCode(input.code);
  const email = input.email.trim().toLowerCase();
  const existing = await getDb().query.clients.findFirst({ where: eq(clients.code, code) });
  if (existing) throw new TRPCError({ code: "CONFLICT", message: "Клиент с таким кодом уже существует" });
  const sameEmail = await getDb().query.clients.findFirst({ where: eq(clients.email, email) });
  if (sameEmail) throw new TRPCError({ code: "CONFLICT", message: "Эта почта уже закреплена за другим клиентом" });
  await getDb().insert(clients).values({
    code,
    name: input.name.trim(),
    email,
    address: input.address.trim(),
    minTotal: input.minTotal,
    discount: input.discount,
  });
}

export async function updateClient(input: Client) {
  await ensureReferenceData();
  const code = cleanCode(input.code);
  const email = input.email.trim().toLowerCase();
  const existing = await getDb().query.clients.findFirst({ where: eq(clients.code, code) });
  if (!existing) throw new TRPCError({ code: "NOT_FOUND", message: "Клиент не найден" });
  const sameEmail = await getDb().query.clients.findFirst({
    where: and(eq(clients.email, email), ne(clients.code, code)),
  });
  if (sameEmail) throw new TRPCError({ code: "CONFLICT", message: "Эта почта уже закреплена за другим клиентом" });
  await getDb().update(clients).set({
    name: input.name.trim(),
    email,
    address: input.address.trim(),
    minTotal: input.minTotal,
    discount: input.discount,
  }).where(eq(clients.code, code));
}
