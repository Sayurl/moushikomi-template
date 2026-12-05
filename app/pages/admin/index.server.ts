import { applications, campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { and, db, desc, eq } from "void/db";
import { z } from "zod";
import { describeCampaign } from "../../src/accept";
import { CAMPAIGN_ID, publishedFields } from "../../src/form/revisions";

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
  };
});

export const head = defineHead(() => ({
  title: "申込一覧",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));

export const APPLICATION_STATUSES = ["received", "confirmed", "accepted"] as const;

/** 申込の状態を変える（受付 → 確認 → 確定。戻すこともできる） */
export const actions = {
  status: defineHandler.withValidator({
    body: z.object({
      id: z.coerce.number().int().positive(),
      status: z.enum(APPLICATION_STATUSES),
    }),
  })(async (c, { body }) => {
    c.header("Cache-Control", "private, no-store");
    await db
      .update(applications)
      .set({ status: body.status })
      .where(and(eq(applications.id, body.id), eq(applications.campaignId, CAMPAIGN_ID)));
  }),
};
