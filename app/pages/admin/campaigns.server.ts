import { campaigns } from "../../src/modules/core/schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, desc } from "void/db";
import { isDenied, requireCapability } from "../../src/staff/authorize";
import { modules } from "../../src/composition.generated";
import { campaignForRequest } from "../../src/campaigns";
import { campaignLimits } from "../../src/modules/capacity/schema";

export type Props = InferProps<typeof loader>;
export const loader = defineHandler(async context => {
  const actor = await requireCapability(context, "settings.manage");
  if (isDenied(actor)) return actor;
  context.header("Cache-Control", "private, no-store");
  const selected = await campaignForRequest(context);
  if (context.req.query("c") !== undefined && !selected) return context.text("Not found", 404);
  return {
    campaigns: await db.select().from(campaigns).orderBy(desc(campaigns.createdAt)),
    paymentEnabled: modules.some(module => ["stripe", "bank-transfer"].includes(module.manifest.id)),
    capacityEnabled: modules.some(module => module.manifest.id === "capacity"),
    capacitySettings: modules.some(module => module.manifest.id === "capacity")
      ? await db.select().from(campaignLimits) : [],
    selectedId: selected?.id ?? "default",
  };
});

export const head = defineHead(() => ({
  title: "キャンペーン管理",
  meta: [
    { name: "viewport", content: "width=device-width, initial-scale=1" },
    { name: "robots", content: "noindex, nofollow" },
  ],
}));
