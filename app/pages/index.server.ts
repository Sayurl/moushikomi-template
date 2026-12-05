import { applications, campaigns } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, eq } from "void/db";
import { CAMPAIGN_ID, formSchema, splitForStorage } from "../src/form-definition";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, CAMPAIGN_ID));
  return { campaign: campaign ? { name: campaign.name, status: campaign.status } : null };
});

export const head = defineHead<Props>((_c, props) => ({
  title: props.campaign ? `${props.campaign.name} 申込フォーム` : "申込フォーム",
}));

export const action = defineHandler.withValidator({ body: formSchema })(async (c, { body }) => {
  const [campaign] = await db.select().from(campaigns).where(eq(campaigns.id, CAMPAIGN_ID));
  if (!campaign || campaign.status !== "open") {
    return c.json({ error: "現在この申込は受け付けていません" }, 409);
  }
  const { email, payload } = splitForStorage(body);
  await db.insert(applications).values({ campaignId: CAMPAIGN_ID, email, payload });
  return c.redirect("/thanks");
});
