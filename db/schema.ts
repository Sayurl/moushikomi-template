import { sql } from "void/db";
import { integer, sqliteTable, text } from "void/schema-d1";

/**
 * キャンペーン（1つの受付単位）。
 * 原則は「1キャンペーン = 1つの D1」だが、v0 は単一キャンペーンで運用する。
 * 既定のキャンペーン行はマイグレーションで投入するので、デプロイ直後から受付できる。
 */
export const campaigns = sqliteTable("campaigns", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  /** 定員。null は無制限（自動締切は第2ブロック） */
  capacity: integer("capacity"),
  /** 締切日時（ISO 8601）。null は締切なし */
  deadline: text("deadline"),
  status: text("status", { enum: ["open", "closed"] }).notNull().default("open"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

/**
 * 申込。追記のみ・行同士が独立。
 * 項目はコード（src/form-definition.ts）で定義し、email 以外の回答は payload に JSON で持つ。
 */
export const applications = sqliteTable("applications", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  campaignId: text("campaign_id")
    .notNull()
    .references(() => campaigns.id),
  /** 申込内容（email 以外の回答）を JSON 文字列で保持 */
  payload: text("payload", { mode: "json" }).$type<Record<string, string>>().notNull(),
  status: text("status", { enum: ["received", "confirmed", "accepted"] })
    .notNull()
    .default("received"),
  email: text("email").notNull(),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});
