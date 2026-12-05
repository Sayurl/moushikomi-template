import { sendEmail } from "void/email";
import { db, eq } from "void/db";
import { campaigns } from "../core/schema";
import { publishedFields } from "../../form/revisions";
import type { ServerModule } from "../server-types";
import { mailSettings } from "./schema";
import { manifest } from "./manifest";

function errorCode(error: unknown): string {
  if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
    return error.code;
  }
  return "UNKNOWN";
}

const confirmMail: ServerModule = {
  manifest,
  async afterAccept({ campaignId, receiptCode, email, payload }) {
    try {
      const [campaign] = await db.select({ name: campaigns.name }).from(campaigns).where(eq(campaigns.id, campaignId));
      const [settings] = await db
        .select({ replyTo: mailSettings.replyTo })
        .from(mailSettings)
        .where(eq(mailSettings.campaignId, campaignId));
      if (!campaign) return;

      const replyTo = settings?.replyTo || undefined;
      const details = (await publishedFields())
        .filter((field) => field.type !== "email")
        .map((field) => `${field.label}：${payload[field.key] ?? ""}`);
      const text = [
        "この度はお申込みありがとうございます。",
        "以下の内容で受け付けました。",
        "",
        `受付番号：${receiptCode}`,
        `受付名：${campaign.name}`,
        "",
        "―― お申込み内容 ――",
        ...details,
        "――――――――――――",
        "",
        "お問い合わせの際は、受付番号をお知らせください。",
        replyTo
          ? "このメールに返信してお問い合わせいただけます。"
          : "このメールは送信専用です。返信いただいてもお答えできません。",
      ].join("\n");

      const result = await sendEmail({
        to: email,
        subject: `【受付完了】${campaign.name}（受付番号 ${receiptCode}）`,
        text,
        ...(replyTo ? { replyTo } : {}),
      });

      if (!result.ok) {
        if ("error" in result) {
          console.error("[confirm-mail] send failed", result.error.code);
        } else {
          for (const delivery of result.deliveries) {
            if (!delivery.ok) console.error("[confirm-mail] delivery failed", delivery.error.code);
          }
        }
      }
    } catch (error) {
      console.error("[confirm-mail] error", errorCode(error));
    }
  },
};

export default confirmMail;
