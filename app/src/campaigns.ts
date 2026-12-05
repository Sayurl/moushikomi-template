import { campaigns } from "./modules/core/schema";
import { db, desc, eq } from "void/db";
import { validCampaignId } from "./campaign-policy";
export { validCampaignId } from "./campaign-policy";

export function generatedCampaignId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  return [...bytes].map(value => value.toString(16).padStart(2, "0")).join("");
}

/** c query parameter is authoritative; absent c selects latest open, then latest created. */
export async function campaignForRequest(context: { req: { query(name: string): string | undefined } }) {
  const requested = context.req.query("c");
  if (requested !== undefined) {
    if (!validCampaignId(requested)) return null;
    const [row] = await db.select().from(campaigns).where(eq(campaigns.id, requested)).limit(1);
    return row ?? null;
  }
  const [open] = await db.select().from(campaigns)
    .where(eq(campaigns.status, "open"))
    .orderBy(desc(campaigns.createdAt), desc(campaigns.id)).limit(1);
  if (open) return open;
  const [latest] = await db.select().from(campaigns)
    .orderBy(desc(campaigns.createdAt), desc(campaigns.id)).limit(1);
  return latest ?? null;
}

export function campaignQuery(id: string): string {
  return `?c=${encodeURIComponent(id)}`;
}
