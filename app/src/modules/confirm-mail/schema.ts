import { sqliteTable, text } from "void/schema-d1";
import { campaigns } from "../core/schema";

/** 受付完了メールの実行時設定（店舗の設定はデータとして D1 に持つ） */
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
