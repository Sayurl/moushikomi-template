import { campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, eq } from "void/db";
import { acceptApplication, describeCampaign, publicModuleConfig } from "../src/accept";
import { publishedFields } from "../src/form/revisions";
import { buildSchema } from "../src/form/fields";
import { modules } from "../src/composition.generated";
import { publicCampaignChoice } from "../src/campaign-policy";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => {
  const openCampaigns = await db.select().from(campaigns).where(eq(campaigns.status, "open"));
  const choice = publicCampaignChoice(openCampaigns);
  const campaign = choice.kind === "single" ? openCampaigns[0] : null;
  if (!campaign) {
    return {
      campaign: null,
      openCampaigns: choice.kind === "list" ? choice.campaigns.map(item => ({ id: item.id, name: item.name })) : [],
      notes: [] as string[],
      moduleConfig: {} as Record<string, unknown>,
      fields: await publishedFields("default"),
      buyer: null,
    };
  }
  return {
    campaign: { id: campaign.id, name: campaign.name, status: campaign.status },
    openCampaigns: [],
    notes: await describeCampaign(campaign.id),
    moduleConfig: publicModuleConfig(),
    fields: await publishedFields(campaign.id),
    buyer: await modules.find((module) => module.manifest.id === "buyers")?.buyerInfo?.(campaign.id) ?? null,
  };
});

export const head = defineHead<Props>((_c, props) => ({
  title: props.campaign ? `${props.campaign.name} 申込フォーム` : "申込フォーム",
}));

export const action = defineHandler(async (c) => {
  const openCampaigns = await db.select().from(campaigns).where(eq(campaigns.status, "open"));
  if (openCampaigns.length !== 1) return c.text("受付中のキャンペーンを選び直してください。", 409);
  const campaignId = openCampaigns[0].id;
  const fields = await publishedFields(campaignId);
  const parsed = buildSchema(fields).safeParse(await c.req.parseBody());
  if (!parsed.success) return c.text("入力内容を確認してください。", 400);
  const body = parsed.data as Record<string, unknown>;
  const fieldNames = new Set(fields.map(field => field.key));
  // 定義済みの項目だけを保存し、モジュールの追加項目（トークン等）は検証にだけ使う
  const fieldValues = Object.entries(body).filter(([key]) => fieldNames.has(key));
  const values = Object.fromEntries(fieldValues.map(([key, value]) => {
    return [key, String(value ?? "")];
  }));
  const email = values.email ?? "";
  const payload = Object.fromEntries(Object.entries(values).filter(([k]) => k !== "email"));
  const result = await acceptApplication(campaignId, email, payload, {
    body: body as Record<string, unknown>,
    ip: c.req.header("CF-Connecting-IP") ?? null,
    origin: new URL(c.req.url).origin,
  });
  // Void のクライアントは 4xx の text/plain 本文をそのままフォームのエラー表示に使う
  if (!result.ok) return c.text(result.reason, 409);
  return c.redirect(result.redirectTo
    ? new URL(result.redirectTo)
    : `/thanks?no=${encodeURIComponent(result.receiptCode)}`);
});
