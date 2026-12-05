import { campaigns } from "../../src/modules/core/schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, eq } from "void/db";
import { acceptApplication, describeCampaign, publicModuleConfig } from "../../src/accept";
import { publishedFields } from "../../src/form/revisions";
import { buildSchema } from "../../src/form/fields";
import { modules } from "../../src/composition.generated";

export type Props = InferProps<typeof loader>;
export const loader = defineHandler(async context => {
  const id = context.req.param("id") ?? "";
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, id));
  if (!campaign) return context.text("Not found", 404);
  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status },
    notes: await describeCampaign(id), moduleConfig: publicModuleConfig(),
    fields: await publishedFields(id),
    buyer: await modules.find(module => module.manifest.id === "buyers")?.buyerInfo?.(id) ?? null,
  };
});

export const action = defineHandler(async context => {
  const campaignId = context.req.param("id") ?? "";
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, campaignId));
  if (!campaign) return context.text("Not found", 404);
  if (campaign.status !== "open") return context.text("受付は終了しました。", 409);
  const fields = await publishedFields(campaignId);
  const parsed = buildSchema(fields).safeParse(await context.req.parseBody());
  if (!parsed.success) return context.text("入力内容を確認してください。", 400);
  const body = parsed.data as Record<string, unknown>;
  const names = new Set(fields.map(field => field.key));
  const values = Object.fromEntries(Object.entries(body).filter(([key]) => names.has(key))
    .map(([key, value]) => [key, String(value ?? "")]));
  const email = values.email ?? "";
  const payload = Object.fromEntries(Object.entries(values).filter(([key]) => key !== "email"));
  const result = await acceptApplication(campaignId, email, payload, {
    body, ip: context.req.header("CF-Connecting-IP") ?? null, origin: new URL(context.req.url).origin,
  });
  if (!result.ok) return context.text(result.reason, 409);
  return context.redirect(result.redirectTo
    ? new URL(result.redirectTo)
    : `/thanks?no=${encodeURIComponent(result.receiptCode)}`);
});

export const head = defineHead<Props>((_context, props) => ({
  title: `${props.campaign.name} 申込フォーム`,
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));
