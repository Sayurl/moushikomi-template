import { campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, eq } from "void/db";
import { acceptApplication, describeCampaign, publicModuleConfig } from "../src/accept";
import { CAMPAIGN_ID, publishedFields } from "../src/form/revisions";
import { buildSchema } from "../src/form/fields";
import { modules } from "../src/composition.generated";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, CAMPAIGN_ID));
  if (!campaign) {
    return {
      campaign: null,
      notes: [] as string[],
      moduleConfig: {} as Record<string, unknown>,
      fields: await publishedFields(),
      buyer: null,
    };
  }
  return {
    campaign: { name: campaign.name, status: campaign.status },
    notes: await describeCampaign(CAMPAIGN_ID),
    moduleConfig: publicModuleConfig(),
    fields: await publishedFields(),
    buyer: await modules.find((module) => module.manifest.id === "buyers")?.buyerInfo?.(CAMPAIGN_ID) ?? null,
  };
});

export const head = defineHead<Props>((_c, props) => ({
  title: props.campaign ? `${props.campaign.name} 申込フォーム` : "申込フォーム",
}));

export const action = defineHandler(async (c) => {
  const fields = await publishedFields();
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
  const result = await acceptApplication(CAMPAIGN_ID, email, payload, {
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
