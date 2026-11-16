import type {
  Client,
  EditableOrderInput,
  EmailExtraction,
  OrderCheck,
  OrderData,
  OrderIssue,
  OrderItem,
  Product,
  ReferenceData,
  SeedEmail,
} from "@contracts/types";

const unitWords: Record<string, string[]> = {
  пач: ["пач", "пачка", "пачки", "пачек"],
  уп: ["уп", "упаковка", "упаковки", "упаковок"],
  рул: ["рул", "рулон", "рулона", "рулонов"],
  кан: ["кан", "канистра", "канистры", "канистр"],
  кор: ["кор", "коробка", "коробки", "коробок"],
  фл: ["фл", "флакон", "флакона", "флаконов"],
  ящик: ["ящик", "ящика", "ящики", "ящиков"],
};

const packageWords: Record<string, string[]> = {
  коробка: unitWords.кор,
  ящик: unitWords.ящик,
};

function norm(value: string | null | undefined) {
  return (value ?? "").toLowerCase().replaceAll("ё", "е").trim();
}

function roundMoney(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function resolveClient(sender: string, extraction: EmailExtraction, clients: Client[]): Client | null {
  const exact = clients.find((client) => norm(client.email) === norm(sender));
  if (exact) return exact;
  const hint = norm(extraction.clientHint);
  if (!hint) return null;
  const compactHint = hint.replace(/[^a-zа-я0-9]/gi, "");
  if (!compactHint) return null;
  return clients.find((client) => {
    const compactName = norm(client.name).replace(/[^a-zа-я0-9]/gi, "");
    return norm(client.code) === hint || compactName.includes(compactHint) || compactHint.includes(compactName);
  }) ?? null;
}

function toBaseQuantity(item: OrderItem, product: Product): number | null {
  if (item.quantity === null || !Number.isFinite(item.quantity) || item.quantity <= 0) return null;
  const unit = norm(item.unit);
  if (!unit) return null;
  if (norm(product.baseUnit) === unit || unitWords[product.baseUnit]?.includes(unit)) return item.quantity;
  if (norm(product.packageName) === unit || packageWords[norm(product.packageName)]?.includes(unit)) return item.quantity * product.packageSize;
  if (["шт", "штук", "штука", "штуки"].includes(unit)) {
    const match = norm(product.name).match(/(\d+)\s*штук/);
    if (match) return item.quantity / Number(match[1]);
  }
  return null;
}

function addDays(date: string, days: number) {
  const [year, month, day] = date.slice(0, 10).split("-").map(Number);
  const result = new Date(Date.UTC(year, month - 1, day + days));
  return result.toISOString().slice(0, 10);
}

function earliestDelivery(receivedAt: string) {
  const time = receivedAt.slice(11, 16) || "00:00";
  return addDays(receivedAt, time <= "15:00" ? 1 : 2);
}

function issue(
  issues: OrderIssue[],
  value: Omit<OrderIssue, "id">,
) {
  issues.push({ ...value, id: `${value.code}-${value.itemId ?? issues.length}` });
}

export function validateOrder(input: OrderData, references: ReferenceData): OrderData {
  const { clients, products } = references;
  const data: OrderData = { ...input, items: input.items.map((item) => ({ ...item })), issues: [], checks: [] };
  const client = clients.find((c) => c.code === data.clientCode) ?? null;
  if (client) data.clientName = client.name;
  const issues: OrderIssue[] = [];
  const checks: OrderCheck[] = [];

  if (!client) {
    issue(issues, { code: "CLIENT_UNKNOWN", severity: "blocker", title: "Клиент не определён", detail: "Создайте или выберите карточку клиента перед подтверждением.", question: "Уточните, пожалуйста, наименование организации и договорной адрес.", ruleCode: "Р-5" });
    checks.push({ code: "SENDER", label: "Отправитель и клиент", status: "blocker", detail: "Карточка клиента не найдена", ruleCode: "Р-5" });
  } else if (!data.senderVerified) {
    issue(issues, { code: "SENDER_UNVERIFIED", severity: "blocker", title: "Отправитель требует проверки", detail: `Адрес отправителя отсутствует в карточке ${client.name}. Скидка и условия показаны предварительно.`, question: "Подтвердите полномочия отправителя через известный контакт клиента.", ruleCode: "Р-5", resolvable: "sender" });
    checks.push({ code: "SENDER", label: "Отправитель и клиент", status: "blocker", detail: "Адрес не найден в карточке клиента", ruleCode: "Р-5" });
  } else {
    checks.push({ code: "SENDER", label: "Отправитель и клиент", status: "pass", detail: `${client.name} · отправитель подтверждён`, ruleCode: "Р-5" });
  }

  if (data.orderNumberConflict) {
    issue(issues, { code: "ORDER_ID_CONFLICT", severity: "blocker", title: "Номер в теме и тексте различается", detail: "Заказ сохранён по номеру из текста, но требует ручной проверки.", question: "Подтвердите правильный номер заказа: номер в теме отличается от номера в тексте." });
    checks.push({ code: "ORDER_ID", label: "Номер заказа", status: "blocker", detail: "Противоречие между темой и текстом" });
  } else {
    checks.push({ code: "ORDER_ID", label: "Номер заказа", status: "pass", detail: data.customerOrderNumber ? `Клиентский номер ${data.customerOrderNumber}` : `Создан внутренний номер ${data.orderNumber}` });
  }

  if (data.items.length === 0) {
    issue(issues, { code: "NO_ITEMS", severity: "blocker", title: "Нет товарных позиций", detail: "Добавьте хотя бы один товар.", question: "Уточните, пожалуйста, товары и их количество." });
    checks.push({ code: "ITEMS", label: "Товары и количество", status: "blocker", detail: "Позиции отсутствуют", ruleCode: "Р-2" });
  }

  let allItemsValid = data.items.length > 0;
  for (const item of data.items) {
    const product = products.find((p) => p.code === item.productCode) ?? null;
    if (!product) {
      allItemsValid = false;
      item.baseQuantity = null;
      const hasCandidates = item.candidateProductCodes.length > 0;
      issue(issues, { code: hasCandidates ? "PRODUCT_AMBIGUOUS" : "PRODUCT_UNKNOWN", severity: "blocker", title: hasCandidates ? "Нужно выбрать вариант товара" : "Товар не найден в каталоге", detail: `${item.rawDescription}${hasCandidates ? `. Варианты: ${item.candidateProductCodes.join(", ")}` : ""}`, question: `Уточните, пожалуйста, точное наименование или артикул: «${item.rawDescription}».`, itemId: item.id });
      continue;
    }
    item.productName = product.name;
    item.baseUnit = product.baseUnit;
    item.unitPrice = product.price;
    const baseQuantity = toBaseQuantity(item, product);
    item.baseQuantity = baseQuantity;
    if (item.quantity === null) {
      allItemsValid = false;
      issue(issues, { code: "QUANTITY_MISSING", severity: "blocker", title: "Не указано количество", detail: product.name, question: `Уточните количество для позиции «${product.name}».`, ruleCode: "Р-2", itemId: item.id });
    } else if (baseQuantity === null) {
      allItemsValid = false;
      issue(issues, { code: "UNIT_UNKNOWN", severity: "blocker", title: "Не удалось пересчитать единицу", detail: `${item.quantity} ${item.unit ?? "без единицы"} · базовая единица: ${product.baseUnit}`, question: `Уточните количество в базовых единицах (${product.baseUnit}) или крупных упаковках (${product.packageName}).`, ruleCode: "Р-2", itemId: item.id });
    } else if (!Number.isInteger(baseQuantity)) {
      allItemsValid = false;
      issue(issues, { code: "QUANTITY_FRACTIONAL", severity: "blocker", title: "Количество не целое в базовых единицах", detail: `${item.quantity} ${item.unit} = ${baseQuantity} ${product.baseUnit}. Округление запрещено.`, question: `Получается ${baseQuantity} ${product.baseUnit}. Уточните целое количество базовых единиц.`, ruleCode: "Р-2", itemId: item.id });
    }
  }
  if (data.items.length > 0) {
    checks.push({ code: "ITEMS", label: "Товары и количество", status: allItemsValid ? "pass" : "blocker", detail: allItemsValid ? "Все позиции пересчитаны в базовые единицы" : "Есть позиции, требующие уточнения", ruleCode: "Р-2" });
  }

  const validItems = data.items.filter((item) => item.productCode && item.baseQuantity !== null && Number.isInteger(item.baseQuantity));
  const canCalculate = data.items.length > 0 && validItems.length === data.items.length;
  data.subtotal = canCalculate ? roundMoney(validItems.reduce((sum, item) => {
    const product = products.find((p) => p.code === item.productCode)!;
    return sum + product.price * item.baseQuantity!;
  }, 0)) : null;
  data.discountPercent = client?.discount ?? 0;
  data.total = data.subtotal === null ? null : roundMoney(data.subtotal * (1 - data.discountPercent / 100));
  data.minTotal = client?.minTotal ?? null;

  if (data.total !== null && client) {
    if (data.total < client.minTotal) {
      const missing = roundMoney(client.minTotal - data.total);
      issue(issues, { code: "MIN_TOTAL", severity: "blocker", title: "Сумма ниже минимальной", detail: `${data.total.toLocaleString("ru-RU")} ₽ после скидки; не хватает ${missing.toLocaleString("ru-RU")} ₽.`, question: `Сумма заказа после скидки ниже минимальной на ${missing.toLocaleString("ru-RU")} ₽. Скорректируйте, пожалуйста, состав заказа.`, ruleCode: "Р-3" });
      checks.push({ code: "MIN_TOTAL", label: "Скидка и минимальная сумма", status: "blocker", detail: `Не хватает ${missing.toLocaleString("ru-RU")} ₽`, ruleCode: "Р-3" });
    } else {
      checks.push({ code: "MIN_TOTAL", label: "Скидка и минимальная сумма", status: "pass", detail: `${data.total.toLocaleString("ru-RU")} ₽ после скидки ${data.discountPercent}%`, ruleCode: "Р-3" });
    }
  } else {
    checks.push({ code: "MIN_TOTAL", label: "Скидка и минимальная сумма", status: "blocker", detail: "Расчёт станет доступен после уточнения позиций", ruleCode: "Р-3" });
  }

  const quantities = new Map<string, number>();
  for (const item of validItems) quantities.set(item.productCode!, (quantities.get(item.productCode!) ?? 0) + item.baseQuantity!);
  let stockPass = true;
  for (const [productCode, quantity] of quantities) {
    const product = products.find((p) => p.code === productCode)!;
    if (quantity > product.stock) {
      stockPass = false;
      issue(issues, { code: "STOCK_SHORTAGE", severity: "blocker", title: "Остатка недостаточно", detail: `${product.name}: запрошено ${quantity} ${product.baseUnit}, по выгрузке доступно ${product.stock}. Остаток не является бронью.`, question: `По выгрузке доступно ${product.stock} ${product.baseUnit} из запрошенных ${quantity}. Подтвердите доступное количество или согласуйте замену.`, ruleCode: "Р-7" });
    }
  }
  checks.push({ code: "STOCK", label: "Остаток по выгрузке", status: quantities.size === 0 ? "blocker" : stockPass ? "info" : "blocker", detail: quantities.size === 0 ? "Нет позиций для проверки" : stockPass ? "Количество доступно; остаток не является бронью" : "Есть дефицит; перед подтверждением перепроверьте остаток", ruleCode: "Р-7" });

  if (data.addressType === "contract") {
    if (client) {
      checks.push({ code: "ADDRESS", label: "Адрес доставки", status: "pass", detail: client.address, ruleCode: "Р-4" });
    } else {
      issue(issues, { code: "ADDRESS_UNKNOWN", severity: "blocker", title: "Договорной адрес недоступен", detail: "Сначала определите клиента.", ruleCode: "Р-4" });
      checks.push({ code: "ADDRESS", label: "Адрес доставки", status: "blocker", detail: "Нет карточки клиента", ruleCode: "Р-4" });
    }
  } else if (data.addressType === "new") {
    if (!data.addressText) {
      issue(issues, { code: "ADDRESS_MISSING", severity: "blocker", title: "Новый адрес не указан полностью", detail: "Введите адрес доставки.", question: "Укажите, пожалуйста, полный адрес доставки.", ruleCode: "Р-4" });
    } else if (!data.addressApproved) {
      issue(issues, { code: "ADDRESS_APPROVAL", severity: "blocker", title: "Новый адрес требует согласования", detail: data.addressText, question: "Согласуйте новый адрес с диспетчером до подтверждения заказа.", ruleCode: "Р-4", resolvable: "address" });
    }
    checks.push({ code: "ADDRESS", label: "Адрес доставки", status: data.addressText && data.addressApproved ? "pass" : "blocker", detail: data.addressApproved ? `${data.addressText} · согласован` : "Требуется согласование с диспетчером", ruleCode: "Р-4" });
  } else {
    issue(issues, { code: "ADDRESS_MISSING", severity: "blocker", title: "Не указан адрес доставки", detail: "Выберите договорной адрес или введите новый.", question: "Подтвердите доставку на договорной адрес или укажите новый адрес.", ruleCode: "Р-4" });
    checks.push({ code: "ADDRESS", label: "Адрес доставки", status: "blocker", detail: "Адрес отсутствует", ruleCode: "Р-4" });
  }

  if (!data.deliveryDate) {
    issue(issues, { code: "DATE_MISSING", severity: "blocker", title: "Не указана дата доставки", detail: `Самая ранняя возможная дата для этого письма — ${earliestDelivery(data.latestReceivedAt)}.`, question: "Уточните, пожалуйста, желаемую дату доставки.", ruleCode: "Р-1" });
    checks.push({ code: "DELIVERY", label: "Дата доставки", status: "blocker", detail: "Дата отсутствует", ruleCode: "Р-1" });
  } else {
    const earliest = earliestDelivery(data.latestReceivedAt);
    if (data.deliveryDate < earliest) {
      issue(issues, { code: "DATE_TOO_EARLY", severity: "blocker", title: "Дата доставки недопустима", detail: `Запрошено ${data.deliveryDate}; по времени получения письма возможно не раньше ${earliest}.`, question: `По правилам приёма можем предложить доставку не раньше ${earliest}. Подтвердите, пожалуйста, эту дату.`, ruleCode: "Р-1" });
      checks.push({ code: "DELIVERY", label: "Дата доставки", status: "blocker", detail: `Возможно не раньше ${earliest}`, ruleCode: "Р-1" });
    } else {
      checks.push({ code: "DELIVERY", label: "Дата доставки", status: "pass", detail: `${data.deliveryDate} · правило соблюдено`, ruleCode: "Р-1" });
    }
  }

  data.issues = issues;
  data.checks = checks;
  return data;
}

export function extractionToEditable(extraction: EmailExtraction): EditableOrderInput {
  return {
    clientCode: null,
    senderVerified: false,
    orderNumber: extraction.orderNumber ?? extraction.bodyOrderNumber ?? extraction.subjectOrderNumber ?? "",
    customerOrderNumber: extraction.orderNumber ?? extraction.bodyOrderNumber ?? extraction.subjectOrderNumber ?? null,
    items: extraction.items,
    addressType: extraction.addressType,
    addressText: extraction.addressText,
    addressApproved: false,
    deliveryDate: extraction.deliveryDate,
  };
}

export function editableToOrderData(
  input: EditableOrderInput,
  latestReceivedAt: string,
  lastAction: OrderData["lastAction"],
  lastRationale: string,
  references: ReferenceData,
): OrderData {
  const client = references.clients.find((c) => c.code === input.clientCode) ?? null;
  const items: OrderItem[] = input.items.map((item, index) => ({
    ...item,
    id: `item-${Date.now()}-${index}`,
    candidateProductCodes: item.candidateProductCodes ?? [],
    baseQuantity: null,
  }));
  return validateOrder({
    clientCode: input.clientCode,
    clientName: client?.name ?? "Неизвестный клиент",
    senderVerified: input.senderVerified,
    orderNumber: input.orderNumber,
    customerOrderNumber: input.customerOrderNumber,
    items,
    addressType: input.addressType,
    addressText: input.addressText,
    addressApproved: input.addressApproved,
    deliveryDate: input.deliveryDate,
    latestReceivedAt,
    orderNumberConflict: false,
    subtotal: null,
    discountPercent: client?.discount ?? 0,
    total: null,
    minTotal: client?.minTotal ?? null,
    issues: [],
    checks: [],
    lastAction,
    lastRationale,
  }, references);
}

export function newOrderData(email: SeedEmail, extraction: EmailExtraction, client: Client | null, generatedNumber: string, references: ReferenceData): OrderData {
  const editable = extractionToEditable(extraction);
  editable.clientCode = client?.code ?? null;
  editable.senderVerified = norm(client?.email) === norm(email.sender);
  editable.orderNumber ||= generatedNumber;
  const data = editableToOrderData(editable, email.receivedAt, extraction.action, extraction.rationale, references);
  data.clientName = client?.name ?? extraction.clientHint ?? "Неизвестный клиент";
  data.orderNumberConflict = Boolean(
    extraction.subjectOrderNumber && extraction.bodyOrderNumber && extraction.subjectOrderNumber !== extraction.bodyOrderNumber,
  );
  return validateOrder(data, references);
}

export function clarificationFor(data: OrderData) {
  const questions = [...new Set(data.issues.map((item) => item.question).filter(Boolean))];
  if (questions.length === 0) return "Уточнений не требуется: все обязательные данные заполнены и проверки пройдены.";
  return `Здравствуйте!\n\nСпасибо за заказ. Для корректной обработки уточните, пожалуйста:\n\n${questions.map((q, index) => `${index + 1}. ${q}`).join("\n")}\n\nПосле ответа мы обновим заказ и подтвердим его.\n\nС уважением,\n«Офис-маркет»`;
}
