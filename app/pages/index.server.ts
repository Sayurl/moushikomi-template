import { campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, eq } from "void/db";
import { acceptApplication, describeCampaign } from "../src/accept";
import { CAMPAIGN_ID, formSchema, splitForStorage } from "../src/form-definition";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, CAMPAIGN_ID));
  if (!campaign) return { campaign: null, notes: [] as string[] };
  return {
    campaign: { name: campaign.name, status: campaign.status },
    notes: await describeCampaign(CAMPAIGN_ID),
  };
});

export const head = defineHead<Props>((_c, props) => ({
  title: props.campaign ? `${props.campaign.name} 申込フォーム` : "申込フォーム",
}));

export const action = defineHandler.withValidator({ body: formSchema })(async (c, { body }) => {
  const { email, payload } = splitForStorage(body);
  const result = await acceptApplication(CAMPAIGN_ID, email, payload);
  // Void のクライアントは 4xx の text/plain 本文をそのままフォームのエラー表示に使う
  if (!result.ok) return c.text(result.reason, 409);
  return c.redirect("/thanks");
});
