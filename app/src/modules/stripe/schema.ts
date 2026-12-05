import { sql } from "void/db";
import { sqliteTable, text } from "void/schema-d1";
import { campaigns } from "../core/schema";

export const stripeSettings = sqliteTable("stripe_settings", {
  campaignId: text("campaign_id").primaryKey().references(() => campaigns.id),
  productName: text("product_name").notNull(),
  currency: text("currency").notNull().default("jpy"),
});

export const stripeEvents = sqliteTable("stripe_events", {
  eventId: text("event_id").primaryKey(),
  type: text("type").notNull(),
  receivedAt: text("received_at").notNull().default(sql`(datetime('now'))`),
});
