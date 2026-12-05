import { defineHandler } from "void";
import { db, eq } from "void/db";
import { campaigns } from "../../src/modules/core/schema";
import { generatedCampaignId, validCampaignId } from "../../src/campaigns";
import { modules } from "../../src/composition.generated";
import { isDenied, requireCapability } from "../../src/staff/authorize";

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
      const amount = Number(price);
      if (!Number.isSafeInteger(amount) || amount < 1 || amount > 100000000) {
        return context.text("代金を確認してください。", 400);
      }
      values.priceYen = amount;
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
  try {
    await db.insert(campaigns).values({
      id, name, status: "closed", statusFlow: source.statusFlow, priceYen: source.priceYen,
    });
    for (const module of modules) await module.copyCampaignSettings?.(sourceId, id);
  } catch {
    return context.text("キャンペーンを作成できませんでした。", 500);
  }
  return context.redirect(`/admin?c=${encodeURIComponent(id)}`);
});
