import { sql } from "void/db";
import { integer, sqliteTable, text } from "void/schema-d1";
import type { ReceiptLine, TaxSummary } from "../../receipt";

/** 発行時点の内容を固定する設定。発行済み receipts の内容はこの表を再参照しない。 */
export const receiptSettings = sqliteTable("receipt_settings", {
  campaignId: text("campaign_id").primaryKey(),
  issuerName: text("issuer_name").notNull(),
  issuerAddress: text("issuer_address"),
  registrationNumber: text("registration_number"),
  registrationDate: text("registration_date"),
  simplifiedInvoice: integer("simplified_invoice").notNull().default(0),
  itemName: text("item_name").notNull(),
  amountYen: integer("amount_yen").notNull(),
  taxRate: integer("tax_rate").notNull().default(10),
});

/**
 * 交付した書類の写し。applications への外部キーは意図的に持たない。
 * 申込データを削除しても、宛名・金額・内容・税額・登録番号を7年残すため。
 */
export const receipts = sqliteTable("receipts", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  receiptNumber: text("receipt_number").notNull().unique(),
  campaignId: text("campaign_id").notNull(),
  applicationId: integer("application_id"),
  receiptCode: text("receipt_code").notNull(),
  documentType: text("document_type", { enum: ["receipt", "invoice"] }).notNull(),
  recipientName: text("recipient_name").notNull(),
  issuerName: text("issuer_name").notNull(),
  issuerAddress: text("issuer_address"),
  registrationNumber: text("registration_number"),
  registrationDate: text("registration_date"),
  qualified: integer("qualified").notNull(),
  simplifiedInvoice: integer("simplified_invoice").notNull(),
  transactionDate: text("transaction_date").notNull(),
  amountYen: integer("amount_yen").notNull(),
  lines: text("lines", { mode: "json" }).$type<ReceiptLine[]>().notNull(),
  taxSummaries: text("tax_summaries", { mode: "json" }).$type<TaxSummary[]>().notNull(),
  relatedReceiptNumber: text("related_receipt_number"),
  issuedAt: text("issued_at").notNull().default(sql`(datetime('now'))`),
  retentionUntil: text("retention_until").notNull(),
});

/** 生のトークンは保存しない。再発行・漏えい対応のため、古い行は revoked_at を持つ。 */
export const receiptAccessTokens = sqliteTable("receipt_access_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  receiptId: integer("receipt_id").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  revokedAt: text("revoked_at"),
});
