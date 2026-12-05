import { applications, campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, desc, eq } from "void/db";
import { z } from "zod";
import { describeCampaign } from "../../src/accept";
import { CAMPAIGN_ID, publishedFields } from "../../src/form/revisions";
import { campaignFlow, changeStatus } from "../../src/status/change";
import { DEFAULT_FLOWS, STATUSES } from "../../src/status/flow";
import { modules } from "../../src/composition.generated";
import { isDenied, requireCapability } from "../../src/staff/authorize";
import { buyerApplications, buyerSettings } from "../../src/modules/buyers/schema";

// 認証（Cloudflare Access）は前段に付ける前提。現状は無認証で一覧を返す。
export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  const actor = await requireCapability(c, "applications.view");
  if (isDenied(actor)) return actor;
  c.header("Cache-Control", "private, no-store");
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, CAMPAIGN_ID));
  const rows = await db
    .select()
    .from(applications)
    .where(eq(applications.campaignId, CAMPAIGN_ID))
    .orderBy(desc(applications.id));
  const buyersEnabled = modules.some((module) => module.manifest.id === "buyers");
  const linkedIds = buyersEnabled
    ? new Set((await db.select({ applicationId: buyerApplications.applicationId }).from(buyerApplications))
      .map((link) => link.applicationId))
    : new Set<number>();
  const [buyerSetting] = buyersEnabled
    ? await db.select().from(buyerSettings).where(eq(buyerSettings.campaignId, CAMPAIGN_ID))
    : [];
  return {
    campaign: campaign ? { name: campaign.name, status: campaign.status } : null,
    notes: await describeCampaign(CAMPAIGN_ID),
    applications: rows.map((row) => ({ ...row, buyerLinked: linkedIds.has(row.id) })),
    buyerMode: buyerSetting?.mode ?? "guest",
    buyersEnabled,
    fields: await publishedFields(),
    statusFlow: await campaignFlow(CAMPAIGN_ID),
    enabledModuleIds: modules.map(module => module.manifest.id),
    actor: { kind: actor.kind, name: actor.kind === "user" ? actor.name : null, capabilities: actor.capabilities },
  };
});

export const head = defineHead(() => ({
  title: "申込一覧",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));

/** 申込の状態と状態の流れを変更する操作 */
export const actions = {
  status: defineHandler.withValidator({
    body: z.object({
      id: z.coerce.number().int().positive(),
      status: z.enum(STATUSES),
    }),
  })(async (c, { body }) => {
    const actor = await requireCapability(c, "applications.updateStatus");
    if (isDenied(actor)) return actor;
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
    const actor = await requireCapability(c, "settings.manage");
    if (isDenied(actor)) return actor;
    c.header("Cache-Control", "private, no-store");
    await db
      .update(campaigns)
      .set({ statusFlow: JSON.stringify(DEFAULT_FLOWS[body.flow]) })
      .where(eq(campaigns.id, CAMPAIGN_ID));
  }),
};
