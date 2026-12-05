import { applications, campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, desc, eq } from "void/db";
import { z } from "zod";
import { describeCampaign } from "../../src/accept";
import { publishedFields } from "../../src/form/revisions";
import { campaignFlow, changeStatus } from "../../src/status/change";
import { DEFAULT_FLOWS, STATUSES } from "../../src/status/flow";
import { modules } from "../../src/composition.generated";
import { isDenied, requireCapability } from "../../src/staff/authorize";
import { buyerApplications, buyerSettings } from "../../src/modules/buyers/schema";
import { campaignForRequest } from "../../src/campaigns";

// 認証（Cloudflare Access）は前段に付ける前提。現状は無認証で一覧を返す。
export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  const actor = await requireCapability(c, "applications.view");
  if (isDenied(actor)) return actor;
  c.header("Cache-Control", "private, no-store");
  const campaign = await campaignForRequest(c);
  if (c.req.query("c") !== undefined && !campaign) return c.text("Not found", 404);
  const campaignId = campaign?.id ?? "default";
  const campaignRows = await db.select({ id: campaigns.id, name: campaigns.name, status: campaigns.status })
    .from(campaigns).orderBy(desc(campaigns.createdAt));
  const rows = await db
    .select()
    .from(applications)
    .where(eq(applications.campaignId, campaignId))
    .orderBy(desc(applications.id));
  const buyersEnabled = modules.some((module) => module.manifest.id === "buyers");
  const linkedIds = buyersEnabled
    ? new Set((await db.select({ applicationId: buyerApplications.applicationId }).from(buyerApplications))
      .map((link) => link.applicationId))
    : new Set<number>();
  const [buyerSetting] = buyersEnabled
    ? await db.select().from(buyerSettings).where(eq(buyerSettings.campaignId, campaignId))
    : [];
  return {
    campaign: campaign ? { name: campaign.name, status: campaign.status } : null,
    notes: await describeCampaign(campaignId),
    applications: rows.map((row) => ({ ...row, buyerLinked: linkedIds.has(row.id) })),
    buyerMode: buyerSetting?.mode ?? "guest",
    buyersEnabled,
    fields: await publishedFields(campaignId),
    statusFlow: await campaignFlow(campaignId),
    campaignId,
    campaigns: campaignRows,
    enabledModuleIds: modules.map(module => module.manifest.id),
    actor: { kind: actor.kind, name: actor.kind === "user" ? actor.name : null, capabilities: actor.capabilities },
  };
});

export const head = defineHead(() => ({
  title: "申込一覧",
  meta: [
    { name: "viewport", content: "width=device-width, initial-scale=1" },
    { name: "robots", content: "noindex, nofollow" },
  ],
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
    const selected = await campaignForRequest(c);
    if (c.req.query("c") !== undefined && !selected) return c.text("Not found", 404);
    const result = await changeStatus(selected?.id ?? "default", body.id, body.status, "admin", {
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
    const selected = await campaignForRequest(c);
    if (!selected) return c.text("Not found", 404);
    await db
      .update(campaigns)
      .set({ statusFlow: JSON.stringify(DEFAULT_FLOWS[body.flow]) })
      .where(eq(campaigns.id, selected.id));
  }),
};
