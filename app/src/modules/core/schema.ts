import { sql } from "void/db";
import { integer, sqliteTable, text } from "void/schema-d1";

/**
 * キャンペーン（1つの受付単位）。原則は「1キャンペーン = 1つの D1」だが、v0 は単一キャンペーン（id=default）。
 * 定員・締切は capacity モジュールが別テーブルで持つ。
 */
export const campaigns = sqliteTable("campaigns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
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
  status: text("status", { enum: ["received", "confirmed", "accepted"] })
    .notNull()
    .default("received"),
  email: text("email").notNull(),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});
