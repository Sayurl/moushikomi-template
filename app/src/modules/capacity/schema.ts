import { integer, sqliteTable, text } from "void/schema-d1";
import { campaigns } from "../core/schema";

/** キャンペーンごとの定員と締切 */
export const campaignLimits = sqliteTable("campaign_limits", {
  campaignId: text("campaign_id")
    .primaryKey()
    .references(() => campaigns.id),
  capacity: integer("capacity").notNull(),
  /** UTC の 'YYYY-MM-DD HH:MM:SS'。null は締切なし */
  deadline: text("deadline"),
});
