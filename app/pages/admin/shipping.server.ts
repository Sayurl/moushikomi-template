import { applications, campaigns } from "../../src/modules/core/schema";
import { shippingSettings } from "../../src/modules/shipping/schema";
import { publishedFields } from "../../src/form/revisions";
import { db, desc, eq } from "void/db";
import { isDenied, requireCapability } from "../../src/staff/authorize";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { campaignFlow } from "../../src/status/change";
import { shippingEnabled } from "../../src/modules/shipping/enabled";
import { shippableStatuses } from "../../src/modules/shipping/eligibility";
import { campaignForRequest } from "../../src/campaigns";

export type Props = InferProps<typeof loader>;
export const loader = defineHandler(async context => {
  const actor = await requireCapability(context, "shipping.manage");
  if (isDenied(actor)) return actor;
  context.header("Cache-Control", "private, no-store");
  if (!shippingEnabled()) return context.text("Not found", 404);
  const campaign = await campaignForRequest(context);
  if (!campaign) return context.text("Not found", 404);
  const campaignId = campaign.id;
  const [settings] = await db.select().from(shippingSettings)
    .where(eq(shippingSettings.campaignId, campaignId));
  const flow = await campaignFlow(campaignId);
  const rows = await db.select().from(applications).where(eq(applications.campaignId, campaignId))
    .orderBy(desc(applications.id));
  const eligibleStatuses = shippableStatuses(flow);
  const candidates = rows.filter(row => eligibleStatuses.includes(row.status));
  const roles = new Set<string>(
    (await publishedFields(campaignId)).flatMap(field => field.role ? [field.role] : []),
  );
  const required = ["recipient_name", "postal_code", "address1", "phone"];
  return {
    campaign: { name: campaign.name }, campaignId,
    settings: settings ?? null,
    candidates,
    missingRoles: required.filter(role => !roles.has(role)),
  };
});

export const head = defineHead(() => ({
  title: "配送",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));
