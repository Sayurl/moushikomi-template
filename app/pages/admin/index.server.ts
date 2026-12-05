import { applications, campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, desc, eq } from "void/db";
import { z } from "zod";
import { describeCampaign } from "../../src/accept";
import { CAMPAIGN_ID, publishedFields } from "../../src/form/revisions";
import { campaignFlow, changeStatus } from "../../src/status/change";
import { DEFAULT_FLOWS, STATUSES } from "../../src/status/flow";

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
    fields: await publishedFields(),
    statusFlow: await campaignFlow(CAMPAIGN_ID),
  };
});

export const head = defineHead(() => ({
  title: "申込一覧",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));

/** 申込の状態を変える（流れの中のどれへでも。キャンセルはいつでも）と、状態の流れを選ぶ */
export const actions = {
  status: defineHandler.withValidator({
    body: z.object({
      id: z.coerce.number().int().positive(),
      status: z.enum(STATUSES),
    }),
  })(async (c, { body }) => {
    c.header("Cache-Control", "private, no-store");
    const result = await changeStatus(CAMPAIGN_ID, body.id, body.status, "admin", {
      origin: new URL(c.req.url).origin,
    });
    // Void のクライアントは 4xx の text/plain 本文をそのまま表示に使う
    if (!result.ok) return c.text(result.error, 409);
  }),
  flow: defineHandler.withValidator({
    body: z.object({ flow: z.enum(["application", "paid_application", "sales"]) }),
  })(async (c, { body }) => {
    c.header("Cache-Control", "private, no-store");
    await db
      .update(campaigns)
      .set({ statusFlow: JSON.stringify(DEFAULT_FLOWS[body.flow]) })
      .where(eq(campaigns.id, CAMPAIGN_ID));
  }),
};
