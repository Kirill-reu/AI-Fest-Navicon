import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "../lib/env";

function key() {
  if (!env.appSecret) throw new Error("Секрет приложения недоступен для защиты почтового пароля");
  return createHash("sha256").update(`orderpilot-mail:${env.appSecret}`).digest();
}

export function encryptMailboxPassword(password: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(password, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

export function decryptMailboxPassword(ciphertext: string) {
  const [ivValue, tagValue, encryptedValue] = ciphertext.split(".");
  if (!ivValue || !tagValue || !encryptedValue) throw new Error("Сохранённые настройки почты повреждены");
  const decipher = createDecipheriv("aes-256-gcm", key(), Buffer.from(ivValue, "base64url"));
  decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedValue, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}
