import { applications } from "../../src/modules/core/schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { desc, db, eq } from "void/db";
import { receiptEnabled } from "../../src/modules/receipt/enabled";
import { isDenied, requireCapability } from "../../src/staff/authorize";
import { campaignForRequest } from "../../src/campaigns";
import { receipts } from "../../src/modules/receipt/schema";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  const actor = await requireCapability(c, "payments.view");
  if (isDenied(actor)) return actor;
  c.header("Cache-Control", "private, no-store");
  if (!receiptEnabled()) return c.text("Not found", 404);
  const campaign = await campaignForRequest(c);
  if (!campaign) return c.text("Not found", 404);
  const [applicationRows, receiptRows] = await Promise.all([
    db.select({
      id: applications.id, receiptCode: applications.receiptCode, status: applications.status,
    })
      .from(applications).where(eq(applications.campaignId, campaign.id)).orderBy(desc(applications.id)),
    db.select().from(receipts).where(eq(receipts.campaignId, campaign.id))
      .orderBy(desc(receipts.id)).limit(100),
  ]);
  return { applications: applicationRows, receipts: receiptRows, campaignId: campaign.id };
});

export const head = defineHead(() => ({
  title: "領収書・請求書",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));
