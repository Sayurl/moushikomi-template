import { campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, eq } from "void/db";
import { acceptApplication, describeCampaign, publicModuleConfig } from "../src/accept";
import { CAMPAIGN_ID, formFields, formSchema, splitForStorage } from "../src/form-definition";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, CAMPAIGN_ID));
  if (!campaign) return { campaign: null, notes: [] as string[], moduleConfig: {} as Record<string, unknown> };
  return {
    campaign: { name: campaign.name, status: campaign.status },
    notes: await describeCampaign(CAMPAIGN_ID),
    moduleConfig: publicModuleConfig(),
  };
});

export const head = defineHead<Props>((_c, props) => ({
  title: props.campaign ? `${props.campaign.name} 申込フォーム` : "申込フォーム",
}));

const FIELD_NAMES = new Set<string>(formFields.map((f) => f.name));

export const action = defineHandler.withValidator({ body: formSchema })(async (c, { body }) => {
  // 定義済みの項目だけを保存し、モジュールの追加項目（トークン等）は検証にだけ使う
  const values = Object.fromEntries(Object.entries(body).filter(([k]) => FIELD_NAMES.has(k))) as Parameters<
    typeof splitForStorage
  >[0];
  const { email, payload } = splitForStorage(values);
  const result = await acceptApplication(CAMPAIGN_ID, email, payload, {
    body: body as Record<string, unknown>,
    ip: c.req.header("CF-Connecting-IP") ?? null,
  });
  // Void のクライアントは 4xx の text/plain 本文をそのままフォームのエラー表示に使う
  if (!result.ok) return c.text(result.reason, 409);
  return c.redirect(`/thanks?no=${encodeURIComponent(result.receiptCode)}`);
});
