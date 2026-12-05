import { sql } from "void/db";
import { integer, sqliteTable, text } from "void/schema-d1";
import { applications, campaigns } from "../core/schema";

export const buyerSettings = sqliteTable("buyer_settings", {
  campaignId: text("campaign_id").primaryKey().references(() => campaigns.id),
  mode: text("mode", { enum: ["guest", "required"] }).notNull().default("guest"),
});

export const buyerApplications = sqliteTable("buyer_applications", {
  applicationId: integer("application_id").primaryKey().references(() => applications.id),
  userId: text("user_id").notNull(),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});
