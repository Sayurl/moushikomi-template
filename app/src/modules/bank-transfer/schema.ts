import { sql } from "void/db";
import { integer, sqliteTable, text } from "void/schema-d1";
import { applications, campaigns } from "../core/schema";

export const bankTransferSettings = sqliteTable("bank_transfer_settings", {
  campaignId: text("campaign_id").primaryKey().references(() => campaigns.id),
  account: text("account", { mode: "json" }).$type<Record<string, string>>().notNull(),
  deadlineDays: integer("deadline_days").notNull().default(7),
});

export const bankImportRows = sqliteTable("bank_import_rows", {
  rowHash: text("row_hash").primaryKey(),
  applicationId: integer("application_id").notNull().references(() => applications.id),
  importedAt: text("imported_at").notNull().default(sql`(datetime('now'))`),
});
