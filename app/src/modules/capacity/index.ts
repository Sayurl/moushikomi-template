import { db, eq, sql } from "void/db";
import { applications } from "../core/schema";
import type { ServerModule } from "../server-types";
import { campaignLimits } from "./schema";
import { manifest } from "./manifest";
import { UNLIMITED_CAPACITY } from "../../campaign-policy";

const TIME_ZONE = "Asia/Tokyo";

async function load(campaignId: string) {
  const [limit] = await db.select().from(campaignLimits).where(eq(campaignLimits.campaignId, campaignId));
  if (!limit) return null;
  const [{ count }] = await db
    .select({ count: sql<number>`count(*)` })
    .from(applications)
    .where(eq(applications.campaignId, campaignId));
  return { ...limit, count };
}

function formatDeadline(utc: string) {
  return new Intl.DateTimeFormat("ja-JP", { timeZone: TIME_ZONE, dateStyle: "medium", timeStyle: "short" }).format(
    new Date(`${utc.replace(" ", "T")}Z`),
  );
}

const capacity: ServerModule = {
  manifest,
  async copyCampaignSettings(fromId, toId) {
    const [settings] = await db.select().from(campaignLimits).where(eq(campaignLimits.campaignId, fromId));
    // 締切日時は開催ごとに違うので写さない（元が過去の締切だと、新しいキャンペーンが最初から締め切られる）
    if (settings) await db.insert(campaignLimits).values({ ...settings, campaignId: toId, deadline: null });
  },
  async removeCampaignSettings(campaignId) {
    await db.delete(campaignLimits).where(eq(campaignLimits.campaignId, campaignId));
  },
  acceptGuards: (campaignId) => [
    sql`(select count(*) from applications where campaign_id = ${campaignId})
        < coalesce((select capacity from campaign_limits where campaign_id = ${campaignId}), 9223372036854775807)`,
    sql`coalesce((select deadline from campaign_limits where campaign_id = ${campaignId}) > datetime('now'), 1)`,
  ],
  async explainRejection(campaignId) {
    const s = await load(campaignId);
    if (!s) return null;
    if (s.count >= s.capacity) return "定員に達したため、受付を締め切りました。";
    if (s.deadline && s.deadline <= new Date().toISOString().slice(0, 19).replace("T", " ")) {
      return "締切日時を過ぎたため、受付を締め切りました。";
    }
    return null;
  },
  async afterAccept({ campaignId }) {
    // 定員に達したら受付状態そのものを閉じる（以後はフォームを出さない）
    await db.run(sql`update campaigns set status = 'closed'
      where id = ${campaignId}
        and (select count(*) from applications where campaign_id = ${campaignId})
            >= (select capacity from campaign_limits where campaign_id = ${campaignId})`);
  },
  async describe(campaignId) {
    const s = await load(campaignId);
    if (!s) return [];
    const lines = s.capacity === UNLIMITED_CAPACITY ? []
      : [`定員 ${s.capacity} 名（残り ${Math.max(0, s.capacity - s.count)} 名）`];
    if (s.deadline) lines.push(`締切 ${formatDeadline(s.deadline)}`);
    return lines;
  },
};
export default capacity;

