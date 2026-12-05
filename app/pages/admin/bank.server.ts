import { defineHandler, defineHead } from "void";
import { isDenied, requireBankAccess } from "../../src/staff/authorize";
import { db, eq } from "void/db";
import { campaignForRequest } from "../../src/campaigns";
import { modules } from "../../src/composition.generated";
import { bankTransferSettings } from "../../src/modules/bank-transfer/schema";
import type { InferProps } from "void";

export type Props = InferProps<typeof loader>;
export const loader = defineHandler(async (context) => {
  const actor = await requireBankAccess(context);
  if (isDenied(actor)) return actor;
  context.header("Cache-Control", "private, no-store");
  if (!modules.some((module) => module.manifest.id === "bank-transfer")) return context.text("Not found", 404);
  const campaign = await campaignForRequest(context);
  if (!campaign) return context.text("Not found", 404);
  const [settings] = await db.select().from(bankTransferSettings)
    .where(eq(bankTransferSettings.campaignId, campaign.id));
  return { configured: Boolean(settings), campaignId: campaign.id };
});
export const head = defineHead(() => ({
  title: "銀行振込の入金確認",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));
