import { db, eq } from "void/db";
import { campaigns, mailSettings } from "../core/schema";
import { publishedFields } from "../../form/revisions";
import { MAIL_PROVIDERS, sendMail, type MailProviderId } from "../../mail";
import type { ServerModule } from "../server-types";
import { manifest } from "./manifest";
import { modules } from "../../composition.generated";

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
        .select({ replyTo: mailSettings.replyTo, provider: mailSettings.provider, mailFrom: mailSettings.mailFrom })
        .from(mailSettings)
        .where(eq(mailSettings.campaignId, campaignId));
      if (!campaign) return;

      const replyTo = settings?.replyTo || undefined;
      const details = (await publishedFields(campaignId))
        .filter((field) => field.type !== "email")
        .map((field) => `${field.label}：${payload[field.key] ?? ""}`);
      const notices = (await Promise.all(modules.map((module) =>
        module.applicantNotice?.(campaignId, receiptCode) ?? Promise.resolve([]))))
        .flat();
      const text = [
        "この度はお申込みありがとうございます。",
        "以下の内容で受け付けました。",
        "",
        `受付番号：${receiptCode}`,
        `受付名：${campaign.name}`,
        "",
        "―― お申込み内容 ――",
        ...details,
        ...(notices.length ? ["", ...notices] : []),
        "――――――――――――",
        "",
        "お問い合わせの際は、受付番号をお知らせください。",
        replyTo
          ? "このメールに返信してお問い合わせいただけます。"
          : "このメールは送信専用です。返信いただいてもお答えできません。",
      ].join("\n");

      const provider = (MAIL_PROVIDERS as string[]).includes(settings?.provider ?? "")
        ? (settings?.provider as MailProviderId)
        : "cloudflare";
      // 送信の失敗は sendMail が記録する（mail_log）。受付は成立しているので、ここでは止めない
      await sendMail(
        {
          to: email,
          subject: `【受付完了】${campaign.name}（受付番号 ${receiptCode}）`,
          text,
          ...(replyTo ? { replyTo } : {}),
        },
        { provider, from: settings?.mailFrom ?? null, purpose: "confirm" },
      );
    } catch (error) {
      console.error("[confirm-mail] error", errorCode(error));
    }
  },
};

export default confirmMail;
