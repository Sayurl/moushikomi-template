import { sqliteTable, text } from "void/schema-d1";
import { campaigns } from "../core/schema";

/** 受付完了メールの実行時設定 */
export const mailSettings = sqliteTable("mail_settings", {
  campaignId: text("campaign_id")
    .primaryKey()
    .references(() => campaigns.id),
  replyTo: text("reply_to"),
});
