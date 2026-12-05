import { sql } from "void/db";
import { integer, sqliteTable, text, uniqueIndex } from "void/schema-d1";

/**
 * キャンペーン（1つの受付単位）。原則は「1キャンペーン = 1つの D1」だが、v0 は単一キャンペーン（id=default）。
 * 定員・締切は capacity モジュールが別テーブルで持つ。
 */
export const campaigns = sqliteTable("campaigns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
  /** 申込の状態の流れ（JSON 配列。src/status/flow.ts）。null は既定の流れ */
  statusFlow: text("status_flow"),
  priceYen: integer("price_yen"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

/** 申込。追記のみ・行同士が独立。email 以外の回答は payload に JSON で持つ */
export const applications = sqliteTable("applications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  /** 申込者に見せる受付番号（src/receipt.ts）。連番の id は外に出さない */
  receiptCode: text("receipt_code").notNull().unique(),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  payload: text("payload", { mode: "json" }).$type<Record<string, string>>().notNull(),
  /** 状態（src/status/flow.ts の語彙。値の検査はアプリ側） */
  status: text("status").notNull().default("received"),
  email: text("email").notNull(),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

export const payments = sqliteTable("payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  applicationId: integer("application_id").notNull().references(() => applications.id),
  method: text("method", { enum: ["stripe", "bank_transfer"] }).notNull(),
  amount: integer("amount").notNull(),
  paidAmount: integer("paid_amount"),
  status: text("status", { enum: ["created", "paid", "expired", "cancelled"] }).notNull().default("created"),
  externalRef: text("external_ref"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  paidAt: text("paid_at"),
}, (table) => ({
  externalRefUnique: uniqueIndex("payments_method_external_ref_unique").on(table.method, table.externalRef),
}));

export const shipments = sqliteTable("shipments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  applicationId: integer("application_id").notNull().references(() => applications.id),
  carrier: text("carrier", { enum: ["yamato", "sagawa", "japanpost", "other"] }).notNull(),
  trackingNumber: text("tracking_number"),
  status: text("status", { enum: ["pending", "issued", "notified"] }).notNull().default("pending"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  issuedAt: text("issued_at"),
  notifiedAt: text("notified_at"),
});

export const formRevisions = sqliteTable("form_revisions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  campaignId: text("campaign_id").notNull().references(() => campaigns.id),
  status: text("status", { enum: ["draft", "published", "retired"] }).notNull(),
  fields: text("fields").notNull(),
  contentHash: text("content_hash").notNull(),
  checkResult: text("check_result"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  publishedAt: text("published_at"),
});

/**
 * 店舗の状態（構成の記録・リソース ID・マイグレーション一式）の預け先。
 * 正はクラウド側に置き、利用者の PC は使い捨てにする（DESIGN_NOTES の復旧の設計）。
 * セットアップウィザードが公開のたびに預け、別の PC では管理画面のリンクから取り戻す。秘密値は入れない。
 */
export const instanceState = sqliteTable("_instance_state", {
  /** ワークスペースからの相対パス（instance.json、app/void.lock.json、app/db/migrations/...） */
  path: text("path").primaryKey(),
  content: text("content").notNull(),
  updatedAt: text("updated_at").notNull().default(sql`(datetime('now'))`),
});

/**
 * 送ったメールの記録（監査と、届かないときの確認用）。本文と宛先のアドレスは持たない（宛先はドメインだけ）。
 */
export const mailLog = sqliteTable("mail_log", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  purpose: text("purpose").notNull(),
  provider: text("provider").notNull(),
  recipientDomain: text("recipient_domain").notNull(),
  subject: text("subject").notNull(),
  ok: integer("ok").notNull(),
  errorCode: text("error_code"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

/** 申込への操作の記録（監査ログ）。状態の変更などを追記だけで残す */
export const applicationEvents = sqliteTable("application_events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  applicationId: integer("application_id")
    .notNull()
    .references(() => applications.id),
  kind: text("kind").notNull(),
  fromValue: text("from_value"),
  toValue: text("to_value"),
  actor: text("actor").notNull(),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

/**
 * 店舗のメールの送り方（店舗の設定はデータとして D1 に持つ）。受付完了・発送通知などメールを送るモジュールが共通で使う。
 * 行が無ければ送らない（送り手 none）。初期値はメールを送るモジュールの seed が入れる
 */
export const mailSettings = sqliteTable("mail_settings", {
  campaignId: text("campaign_id")
    .primaryKey()
    .references(() => campaigns.id),
  replyTo: text("reply_to"),
  /** 送り手（src/mail の MailProviderId）。cloudflare / resend / none */
  provider: text("provider").notNull().default("cloudflare"),
  /** 送信元アドレス（resend などで使う。cloudflare は void.config.ts の email.from） */
  mailFrom: text("mail_from"),
});
