import { defineHandler } from "void";
import { db } from "void/db";
import { z } from "zod";
import { CAMPAIGN_ID } from "../../src/form/revisions";
import { buyerSettings } from "../../src/modules/buyers/schema";
import { isDenied, requireCapability } from "../../src/staff/authorize";

export const PUT = defineHandler(async (c) => {
  const actor = await requireCapability(c, "settings.manage");
  if (isDenied(actor)) return actor;
  const body = z.object({ mode: z.enum(["guest", "required"]) }).safeParse(await c.req.json());
  if (!body.success) return c.text("設定が正しくありません。", 400);
  await db.insert(buyerSettings).values({ campaignId: CAMPAIGN_ID, mode: body.data.mode })
    .onConflictDoUpdate({ target: buyerSettings.campaignId, set: { mode: body.data.mode } });
  c.header("Cache-Control", "private, no-store");
  return c.body(null, 204);
});
