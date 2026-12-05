import { sql } from "void/db";
import { integer, sqliteTable, text } from "void/schema-d1";
import { applications, campaigns } from "../core/schema";

export const stripeSettings = sqliteTable("stripe_settings", {
  campaignId: text("campaign_id").primaryKey().references(() => campaigns.id),
  productName: text("product_name").notNull(),
  amountYen: integer("amount_yen").notNull(),
  currency: text("currency").notNull().default("jpy"),
});

export const payments = sqliteTable("payments", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  applicationId: integer("application_id").notNull().references(() => applications.id),
  sessionId: text("session_id").notNull().unique(),
  amount: integer("amount").notNull(),
  status: text("status", { enum: ["created", "paid", "expired"] }).notNull().default("created"),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
  paidAt: text("paid_at"),
});

export const stripeEvents = sqliteTable("stripe_events", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: text("received_at").notNull().default(sql`(datetime('now'))`),
});
