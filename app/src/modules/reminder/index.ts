import type { ServerModule } from "../server-types";
import { manifest } from "./manifest";
import { db, eq } from "void/db";
import { reminderSettings } from "./schema";
import { reminderSettingsForCopy } from "../../campaign-policy";
// 構成一覧からも参照されるため、DB とメール送信を行う runner はここへ import しない。
const reminder: ServerModule = {
  manifest,
  async copyCampaignSettings(fromId, toId) {
    const [settings] = await db.select().from(reminderSettings)
      .where(eq(reminderSettings.campaignId, fromId));
    if (settings) await db.insert(reminderSettings).values({
      ...reminderSettingsForCopy(settings), campaignId: toId,
    });
  },
  async removeCampaignSettings(campaignId) {
    await db.delete(reminderSettings).where(eq(reminderSettings.campaignId, campaignId));
  },
};

export default reminder;
