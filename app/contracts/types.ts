export * from "./errors";

export type OrderStatus = "needs_attention" | "ready" | "confirmed" | "cancelled";
export type EmailAction = "new_order" | "update" | "clarification" | "cancellation";
export type IssueSeverity = "blocker" | "warning" | "info";

export interface Product {
  code: string;
  name: string;
  baseUnit: string;
  aliases: string[];
  price: number;
  stock: number;
  packageName: string;
  packageSize: number;
  /** Inactive products stay readable in existing orders but are hidden from new input. */
  active?: boolean;
}

export interface ReferenceData {
  products: Product[];
  clients: Client[];
}

export interface Client {
  code: string;
  name: string;
  email: string;
  address: string;
  minTotal: number;
  discount: number;
  acceptedOrders?: string | null;
}

export interface BusinessRule {
  code: string;
  topic: string;
  text: string;
}

export interface SeedEmail {
  externalId: string;
  receivedAt: string;
  sender: string;
  subject: string;
  body: string;
}

export interface ExtractionItem {
  rawDescription: string;
  productCode: string | null;
  candidateProductCodes: string[];
  quantity: number | null;
  unit: string | null;
  note?: string | null;
}

export interface EmailExtraction {
  action: EmailAction;
  orderNumber: string | null;
  subjectOrderNumber: string | null;
  bodyOrderNumber: string | null;
  clientHint: string | null;
  items: ExtractionItem[];
  addressType: "contract" | "new" | "missing";
  addressText: string | null;
  deliveryDate: string | null;
  separateNewOrder: boolean;
  fullReplacement: boolean;
  rationale: string;
}

export interface OrderItem extends ExtractionItem {
  id: string;
  baseQuantity: number | null;
  /** Snapshot of catalogue values used for this order version. */
  productName?: string;
  baseUnit?: string;
  unitPrice?: number;
}

export interface OrderIssue {
  id: string;
  code: string;
  severity: IssueSeverity;
  title: string;
  detail: string;
  question?: string;
  ruleCode?: string;
  itemId?: string;
  resolvable?: "sender" | "address";
}

export interface OrderCheck {
  code: string;
  label: string;
  status: "pass" | "blocker" | "warning" | "info";
  detail: string;
  ruleCode?: string;
}

export interface OrderData {
  clientCode: string | null;
  clientName: string;
  senderVerified: boolean;
  orderNumber: string;
  customerOrderNumber: string | null;
  items: OrderItem[];
  addressType: "contract" | "new" | "missing";
  addressText: string | null;
  addressApproved: boolean;
  deliveryDate: string | null;
  latestReceivedAt: string;
  orderNumberConflict: boolean;
  subtotal: number | null;
  discountPercent: number;
  total: number | null;
  minTotal: number | null;
  issues: OrderIssue[];
  checks: OrderCheck[];
  lastAction: EmailAction;
  lastRationale: string;
}

export interface OrderHistoryEntry {
  version: number;
  emailExternalId: string;
  receivedAt: string;
  action: EmailAction | "confirmed" | "edited";
  summary: string;
}

export interface OrderDTO {
  id: number;
  orderKey: string;
  status: OrderStatus;
  version: number;
  current: OrderData;
  history: OrderHistoryEntry[];
  sourceEmailIds: string[];
  updatedAt: string;
}

export interface EmailDTO {
  id: number;
  externalId: string;
  receivedAt: string;
  sender: string;
  subject: string;
  body: string;
  orderId: number | null;
  extraction: EmailExtraction | null;
}

export interface WorkspaceData {
  orders: OrderDTO[];
  emails: EmailDTO[];
  stats: {
    emails: number;
    orders: number;
    attention: number;
    ready: number;
    confirmed: number;
  };
}

export type MailboxCategory = "new_order" | "update" | "clarification" | "cancellation" | "not_order" | "uncertain";
export type MailMessageStatus = "processed" | "skipped" | "review" | "error";

export interface MailboxView {
  id: number;
  email: string;
  host: string;
  port: number;
  secure: boolean;
  autoSync: boolean;
  lastSyncAt: string | null;
  lastError: string | null;
  passwordConfigured: boolean;
}

export interface MailMessageDTO {
  id: number;
  externalId: string;
  sender: string;
  subject: string;
  body: string;
  receivedAt: string;
  category: MailboxCategory;
  confidence: number;
  status: MailMessageStatus;
  reason: string;
  orderId: number | null;
  orderNumber: string | null;
  error: string | null;
  createdAt: string;
}

export interface EditableOrderInput {
  clientCode: string | null;
  senderVerified: boolean;
  orderNumber: string;
  customerOrderNumber: string | null;
  items: ExtractionItem[];
  addressType: "contract" | "new" | "missing";
  addressText: string | null;
  addressApproved: boolean;
  deliveryDate: string | null;
}
