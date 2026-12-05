import { and, db, eq } from "void/db";
import { applications, campaigns, mailSettings, shipments } from "../core/schema";
import { sendMail, MAIL_PROVIDERS, type MailProviderId } from "../../mail";
import type { ServerModule } from "../server-types";
import { manifest } from "./manifest";
import { shippingSettings } from "./schema";

const TRACKING: Record<string, { name: string; url: string }> = {
  yamato: { name: "ヤマト運輸", url: "https://toi.kuronekoyamato.co.jp/cgi-bin/tneko" },
  sagawa: { name: "佐川急便", url: "https://k2k.sagawa-exp.co.jp/p/sagawa/web/okurijoinput.jsp" },
  japanpost: { name: "日本郵便", url: "https://trackings.post.japanpost.jp/services/srv/search/" },
};

/**
 * 送り状番号が入った（issued の）出荷について、発送のお知らせを送る。成功したら notified にする。
 * 状態が発送済になったとき（onStatusChange）と、発送済の申込に2回目以降の出荷を取り込んだとき（分割発送）に呼ぶ
 */
export async function notifyIssuedShipments(campaignId: string, applicationId: number): Promise<void> {
    const [app] = await db.select().from(applications).where(and(
      eq(applications.id, applicationId), eq(applications.campaignId, campaignId),
    ));
    const [campaign] = await db.select({ name: campaigns.name }).from(campaigns)
      .where(eq(campaigns.id, campaignId));
    const [settings] = await db.select().from(mailSettings)
      .where(eq(mailSettings.campaignId, campaignId));
    const rows = await db.select().from(shipments).where(and(
      eq(shipments.applicationId, applicationId), eq(shipments.status, "issued"),
    ));
    if (!app || !campaign || !settings || rows.length === 0) return;
    const lines = rows.flatMap(row => {
      const carrier = TRACKING[row.carrier];
      if (!carrier || !row.trackingNumber) return [];
      return [`配送会社：${carrier.name}`, `お問い合わせ番号：${row.trackingNumber}`, carrier.url];
    });
    const provider = (MAIL_PROVIDERS as string[]).includes(settings.provider)
      ? settings.provider as MailProviderId : "none";
    const result = await sendMail({
      to: app.email,
      subject: `【発送のお知らせ】${campaign.name}（受付番号 ${app.receiptCode}）`,
      text: ["お申込みいただいた品物を発送しました。", "", `受付番号：${app.receiptCode}`,
        ...lines, "", "お届けまで、もうしばらくお待ちください。"].join("\n"),
      ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
    }, { provider, from: settings.mailFrom, purpose: "shipping" });
    if (result.ok) {
      await db.update(shipments).set({ status: "notified", notifiedAt: new Date().toISOString() })
        .where(and(eq(shipments.applicationId, applicationId), eq(shipments.status, "issued")));
    }
}

const shipping: ServerModule = {
  manifest,
  async copyCampaignSettings(fromId, toId) {
    const [settings] = await db.select().from(shippingSettings).where(eq(shippingSettings.campaignId, fromId));
    if (settings) await db.insert(shippingSettings).values({ ...settings, campaignId: toId });
  },
  async removeCampaignSettings(campaignId) {
    await db.delete(shippingSettings).where(eq(shippingSettings.campaignId, campaignId));
  },
  async onStatusChange({ campaignId, applicationId, to }) {
    if (to === "shipped") await notifyIssuedShipments(campaignId, applicationId);
  },
};

export default shipping;
