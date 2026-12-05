import type { ServerModule } from "../server-types";
import { manifest } from "./manifest";
import { and, db, desc, eq } from "void/db";
import { formRevisions, mailSettings } from "./schema";
import { publishedRevisionForCopy } from "../../campaign-policy";

const core: ServerModule = {
  manifest,
  async copyCampaignSettings(fromId, toId) {
    const sourceRows = await db.select().from(formRevisions)
      .where(eq(formRevisions.campaignId, fromId)).orderBy(desc(formRevisions.id));
    const sourcePublished = publishedRevisionForCopy(sourceRows);
    if (sourcePublished) {
      await db.insert(formRevisions).values({
        campaignId: toId, status: "published", fields: sourcePublished.fields,
        contentHash: sourcePublished.contentHash, checkResult: null,
        publishedAt: new Date().toISOString(),
      });
    }
    const [mail] = await db.select().from(mailSettings).where(eq(mailSettings.campaignId, fromId));
    if (mail) await db.insert(mailSettings).values({ ...mail, campaignId: toId });
  },
  async removeCampaignSettings(campaignId) {
    await db.delete(formRevisions).where(eq(formRevisions.campaignId, campaignId));
    await db.delete(mailSettings).where(eq(mailSettings.campaignId, campaignId));
  },
};
export default core;
