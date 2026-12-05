import { defineHandler } from "void";
import { db, eq, sql } from "void/db";
import { applications, campaigns } from "../../src/modules/core/schema";
import { campaignLimits } from "../../src/modules/capacity/schema";
import { generatedCampaignId, validCampaignId } from "../../src/campaigns";
import { campaignPriceEditable, parseCapacityInput, UNLIMITED_CAPACITY,
  parseDeadlineInput } from "../../src/campaign-policy";
import { modules } from "../../src/composition.generated";
import { isDenied, requireCapability } from "../../src/staff/authorize";

const capacityConflictMessage = "受付済み件数が定員を超えたため保存できません。"
  + "申込件数を確認して再度お試しください。";

export const POST = defineHandler(async context => {
  const actor = await requireCapability(context, "settings.manage");
  if (isDenied(actor)) return actor;
  const selectedId = context.req.query("c");
  if (selectedId !== undefined) {
    const [selected] = await db.select({ id: campaigns.id }).from(campaigns)
      .where(eq(campaigns.id, selectedId));
    if (!selected) return context.text("Not found", 404);
  }
  const form = await context.req.formData();
  const operation = String(form.get("operation") ?? "create");
  if (operation === "update") {
    const id = String(form.get("id") ?? "");
    if (selectedId !== undefined && selectedId !== id) {
      return context.text("キャンペーンの指定が一致しません。", 409);
    }
    const name = String(form.get("name") ?? "").trim();
    const status = String(form.get("status") ?? "");
    if (!validCampaignId(id) || !name || name.length > 100 || !["open", "closed"].includes(status)) {
      return context.text("入力内容を確認してください。", 400);
    }
    const values: { name: string; status: "open" | "closed"; priceYen?: number } = {
      name, status: status as "open" | "closed",
    };
    const price = form.get("priceYen");
    if (price !== null) {
      if (!campaignPriceEditable(modules.map(module => module.manifest.id))) {
        return context.text("この構成では代金を変更できません。", 400);
      }
      const amount = Number(price);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000) {
        return context.text("代金を確認してください。", 400);
      }
      values.priceYen = amount;
    }
    const hasCapacityInput = form.has("capacity") || form.has("deadlineLocal");
    const capacityEnabled = modules.some(module => module.manifest.id === "capacity");
    if (hasCapacityInput && !capacityEnabled) {
      return context.text("この構成では定員と締切を変更できません。", 400);
    }
    if (capacityEnabled) {
      const [settings] = await db.select().from(campaignLimits)
        .where(eq(campaignLimits.campaignId, id));
      let capacity = settings?.capacity ?? UNLIMITED_CAPACITY;
      let deadline = settings?.deadline ?? null;
      if (hasCapacityInput) {
        if (form.has("capacity")) {
          const [countRow] = await db.select({ count: sql<number>`count(*)` }).from(applications)
            .where(eq(applications.campaignId, id));
          const parsed = parseCapacityInput(String(form.get("capacity") ?? ""), countRow.count);
          if (!parsed.ok) return context.text(parsed.error, 400);
          capacity = parsed.capacity ?? UNLIMITED_CAPACITY;
        }
        if (form.has("deadlineLocal")) {
          const parsedDeadline = parseDeadlineInput(form.get("deadlineLocal"), form.get("deadlineOffset"));
          if (!parsedDeadline.ok) {
            return context.text("締切日時を確認してください。", 400);
          }
          deadline = parsedDeadline.deadline;
        }
      }
      if (settings) {
        const updated = await db.all<{ campaign_id: string }>(sql`
          UPDATE campaign_limits SET capacity = ${capacity}, deadline = ${deadline}
          WHERE campaign_id = ${id}
            AND (SELECT count(*) FROM applications WHERE campaign_id = ${id}) <= ${capacity}
          RETURNING campaign_id`);
        if (updated.length === 0) {
          return context.text(capacityConflictMessage, 400);
        }
      } else {
        const inserted = await db.all<{ campaign_id: string }>(sql`
          INSERT INTO campaign_limits (campaign_id, capacity, deadline)
          SELECT ${id}, ${capacity}, ${deadline}
          WHERE (SELECT count(*) FROM applications WHERE campaign_id = ${id}) <= ${capacity}
          RETURNING campaign_id`);
        if (inserted.length === 0) {
          return context.text(capacityConflictMessage, 400);
        }
      }
    }
    await db.update(campaigns).set(values).where(eq(campaigns.id, id));
    return context.redirect(selectedId
      ? `/admin/campaigns?c=${encodeURIComponent(selectedId)}` : "/admin/campaigns");
  }
  const name = String(form.get("name") ?? "").trim();
  const sourceId = String(form.get("sourceId") ?? "");
  const requestedId = String(form.get("id") ?? "").trim();
  if (!name || name.length > 100 || !sourceId || (requestedId && !validCampaignId(requestedId))) {
    return context.text("入力内容を確認してください。", 400);
  }
  const [source] = await db.select().from(campaigns).where(eq(campaigns.id, sourceId));
  if (!source) return context.text("写し元のキャンペーンが見つかりません。", 404);
  const id = requestedId || generatedCampaignId();
  if (!validCampaignId(id)) return context.text("URL ID が正しくありません。", 400);
  const [duplicate] = await db.select({ id: campaigns.id }).from(campaigns).where(eq(campaigns.id, id));
  if (duplicate) return context.text("この URL ID はすでに使われています。", 409);
  let inserted = false;
  try {
    await db.insert(campaigns).values({
      id, name, status: "closed", statusFlow: source.statusFlow, priceYen: source.priceYen,
    });
    inserted = true;
    for (const module of modules) await module.copyCampaignSettings?.(sourceId, id);
  } catch {
    if (inserted) {
      const cleanup = await Promise.allSettled(
        modules.map(module => module.removeCampaignSettings?.(id)),
      );
      if (cleanup.every(result => result.status === "fulfilled")) {
        await db.delete(campaigns).where(eq(campaigns.id, id));
      }
    }
    return context.text("キャンペーンを作成できませんでした。", 500);
  }
  return context.redirect(`/admin?c=${encodeURIComponent(id)}`);
});
