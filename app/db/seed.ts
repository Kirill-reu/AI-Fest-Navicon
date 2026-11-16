import "dotenv/config";
import { SEED_EMAILS } from "@contracts/case-data";
import { extractEmail } from "../api/ai/extract-email";
import { findOrderByExternalEmail, processIncomingEmail, seedAcceptedOrders } from "../api/order-service";
import { getReferenceData } from "../api/reference-service";

async function seed() {
  console.log("Seeding accepted orders...");
  await seedAcceptedOrders();
  const references = await getReferenceData();

  for (let start = 0; start < SEED_EMAILS.length; start += 4) {
    const batch = SEED_EMAILS.slice(start, start + 4);
    const pending = [];
    for (const email of batch) {
      if (await findOrderByExternalEmail(email.externalId) === null) pending.push(email);
    }
    if (pending.length === 0) continue;
    console.log(`Extracting ${pending.map((email) => email.externalId).join(", ")}`);
    const extracted = await Promise.all(pending.map(async (email) => ({ email, extraction: await extractEmail(email, references) })));
    for (const item of extracted) {
      const order = await processIncomingEmail(item.email, item.extraction);
      console.log(`${item.email.externalId} -> ${order.current.orderNumber} [${order.status}]`);
    }
  }
  console.log("Done.");
  process.exit(0);
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
