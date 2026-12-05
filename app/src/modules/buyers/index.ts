import { getSession } from "void/auth";
import { db, eq } from "void/db";
import type { ServerModule } from "../server-types";
import { manifest } from "./manifest";
import { buyerApplications, buyerSettings } from "./schema";

export async function currentBuyer() {
  const session = getSession();
  if (!session) return null;
  const user = session.user as typeof session.user & { role?: string; banned?: boolean };
  return user.role === "buyer" && !user.banned ? { id: user.id, name: user.name } : null;
}

export async function modeForCampaign(campaignId: string): Promise<"guest" | "required"> {
  const [settings] = await db.select().from(buyerSettings)
    .where(eq(buyerSettings.campaignId, campaignId));
  return settings?.mode ?? "guest";
}

const buyers: ServerModule = {
  manifest,
  async copyCampaignSettings(fromId, toId) {
    const [settings] = await db.select().from(buyerSettings).where(eq(buyerSettings.campaignId, fromId));
    if (settings) await db.insert(buyerSettings).values({ ...settings, campaignId: toId });
  },
  async removeCampaignSettings(campaignId) {
    await db.delete(buyerSettings).where(eq(buyerSettings.campaignId, campaignId));
  },
  async verifySubmission({ campaignId, userId }) {
    if (await modeForCampaign(campaignId) === "required" && !userId) {
      return "この申込には会員ログインが必要です。"
        + "ログインしてからお申し込みください。";
    }
    return null;
  },
  async afterAccept(application) {
    if (!application.userId) return;
    await db.insert(buyerApplications).values({
      applicationId: application.applicationId,
      userId: application.userId,
    });
  },
  async buyerInfo(campaignId: string) {
    return { mode: await modeForCampaign(campaignId), user: await currentBuyer() };
  },
  async describe() {
    return [];
  },
};

export default buyers;
