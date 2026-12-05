import { campaigns } from "../core/schema";
import { text, sqliteTable } from "void/schema-d1";

export const shippingSettings = sqliteTable("shipping_settings", {
  campaignId: text("campaign_id").primaryKey().references(() => campaigns.id),
  sender: text("sender", { mode: "json" }).$type<Record<string, string>>().notNull(),
  itemName: text("item_name").notNull(),
  carrierOptions: text("carrier_options", { mode: "json" }).$type<Record<string, string>>().notNull().default({}),
  defaultTemperature: text("default_temperature").notNull().default("normal"),
});
