import { applications, campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, desc, eq } from "void/db";
import { describeCampaign } from "../../src/accept";
import { CAMPAIGN_ID } from "../../src/form-definition";

// 認証（Cloudflare Access）は前段に付ける前提。現状は無認証で一覧を返す。
export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  c.header("Cache-Control", "private, no-store");
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, CAMPAIGN_ID));
  const rows = await db
    .select()
    .from(applications)
    .where(eq(applications.campaignId, CAMPAIGN_ID))
    .orderBy(desc(applications.id));
  return {
    campaign: campaign ? { name: campaign.name, status: campaign.status } : null,
    notes: await describeCampaign(CAMPAIGN_ID),
    applications: rows,
  };
});

export const head = defineHead(() => ({
  title: "申込一覧",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));
