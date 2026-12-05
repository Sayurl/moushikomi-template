import { and, db, eq, inArray } from "void/db";
import { applications, shipments } from "../../../src/modules/core/schema";
import { shippingSettings } from "../../../src/modules/shipping/schema";
import { toJapanPost, toSagawaEhiden, toYamatoB2 } from "../../../src/modules/shipping/carriers";
import type { ShipmentRecord } from "../../../src/modules/shipping/carriers/types";
import { encodeShiftJis } from "../../../src/modules/shipping/encoding";
import { validateFields, type FieldRole, type FormField } from "../../../src/form/fields";
import { publishedFields } from "../../../src/form/revisions";
import { campaignForRequest } from "../../../src/campaigns";
import { isDenied, requireCapability } from "../../../src/staff/authorize";
import { defineHandler } from "void";
import { shippingEnabled } from "../../../src/modules/shipping/enabled";
import { campaignFlow } from "../../../src/status/change";
import { shippableStatuses } from "../../../src/modules/shipping/eligibility";

export const POST = defineHandler(async context => {
  const actor = await requireCapability(context, "shipping.manage");
  if (isDenied(actor)) return actor;
  const campaign = await campaignForRequest(context);
  if (!campaign) return new Response("Not found", { status: 404 });
  const campaignId = campaign.id;
  if (!shippingEnabled()) return new Response("Not found", { status: 404 });
  const form = await context.req.formData();
  const ids = form.getAll("applicationId").map(Number).filter(id => Number.isInteger(id) && id > 0);
  const carrier = String(form.get("carrier") ?? "");
  const shipDate = String(form.get("shipDate") ?? "");
  const temperature = String(form.get("temperature") ?? "normal");
  const invalidRequest = !ids.length
    || !["yamato", "sagawa", "japanpost"].includes(carrier)
    || !/^\d{4}-\d{2}-\d{2}$/.test(shipDate)
    || !["normal", "refrigerated", "frozen"].includes(temperature);
  if (invalidRequest) return errorPage("出力条件を確認してください。", 400, campaignId);
  const fields = await publishedFields(campaignId);
  const validation = validateFields(fields);
  const required = ["recipient_name", "postal_code", "address1", "phone"];
  const roles = new Map(fields.filter(field => field.role).map(field => [field.role!, field]));
  if (!validation.ok || required.some(role => !roles.has(role as FieldRole))) {
    return errorPage(
      "公開版のフォームに配送で必要な役割がありません。"
        + "フォームの項目を編集してください。",
      409,
      campaignId,
    );
  }
  const [settings] = await db.select().from(shippingSettings)
    .where(eq(shippingSettings.campaignId, campaignId));
  if (!settings) return errorPage("先に依頼主の設定を保存してください。", 409, campaignId);
  const rows = await db.select().from(applications).where(and(
    eq(applications.campaignId, campaignId), inArray(applications.id, ids),
  ));
  const blocked = rows.some(row => ["completed", "cancelled"].includes(row.status));
  const eligible = shippableStatuses(await campaignFlow(campaignId));
  const ineligible = rows.some(row => !eligible.includes(row.status));
  if (rows.length !== new Set(ids).size || blocked || ineligible) {
    return errorPage(
      "対象の申込を確認できません。ページを更新してください。", 409, campaignId,
    );
  }
  const fieldKey = (role: string) => roles.get(role as FieldRole)!.key;
  const records: ShipmentRecord[] = rows.map(row => ({
    orderRef: row.receiptCode,
    recipient: {
      name: row.payload[fieldKey("recipient_name")] ?? "",
      nameKana: roles.has("recipient_kana") ? row.payload[fieldKey("recipient_kana")] : undefined,
      postalCode: row.payload[fieldKey("postal_code")] ?? "",
      address1: row.payload[fieldKey("address1")] ?? "",
      address2: roles.has("address2") ? row.payload[fieldKey("address2")] : "",
      phone: row.payload[fieldKey("phone")] ?? "",
    },
    sender: {
      name: settings.sender.name ?? "", postalCode: settings.sender.postalCode ?? "",
      address1: settings.sender.address1 ?? "", address2: settings.sender.address2 ?? "",
      phone: settings.sender.phone ?? "",
    },
    itemName: settings.itemName, shipDate, temperature: temperature as ShipmentRecord["temperature"],
  }));
  const options = settings.carrierOptions ?? {};
  const result = carrier === "yamato" ? toYamatoB2(records, options)
    : carrier === "sagawa" ? toSagawaEhiden(records, options) : toJapanPost(records, options);
  if (!result.ok) {
    const reasons = result.errors.map(error => `${error.orderRef || "共通"}：${error.field} ${error.message}`);
    return errorPage(reasons.join("；"), 422, campaignId);
  }
  let bytes: Uint8Array;
  try {
    bytes = result.value.encoding === "shift_jis"
      ? encodeShiftJis(result.value.content)
      : new TextEncoder().encode(result.value.content);
  } catch (error) {
    const message = error instanceof Error ? error.message : "文字コードを変換できません。";
    return errorPage(message, 422, campaignId);
  }
  // 同じ申込・同じ配送会社の未発行（pending）の出荷があれば使い回す（出力し直しで pending を増やさない）
  const existing = await db.select({ applicationId: shipments.applicationId }).from(shipments).where(and(
    inArray(shipments.applicationId, rows.map(row => row.id)),
    eq(shipments.carrier, carrier as "yamato" | "sagawa" | "japanpost"),
    eq(shipments.status, "pending"),
  ));
  const hasPending = new Set(existing.map(row => row.applicationId));
  const toCreate = rows.filter(row => !hasPending.has(row.id));
  if (toCreate.length > 0) {
    await db.insert(shipments).values(toCreate.map(row => ({
      applicationId: row.id, carrier: carrier as "yamato" | "sagawa" | "japanpost", status: "pending" as const,
    })));
  }
  const stamp = shipDate.replaceAll("-", "");
  const carrierName = carrier === "yamato" ? "ヤマト運輸" : carrier === "sagawa" ? "佐川急便" : "日本郵便";
  return new Response(bytes as BodyInit, { headers: {
    "Content-Type": `text/csv; charset=${result.value.encoding === "shift_jis" ? "Shift_JIS" : "utf-8"}`,
    "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(`${carrierName}-${stamp}.csv`)}`,
    "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
  } });
});

function errorPage(message: string, status: number, campaignId: string) {
  const escaped = message.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const html = `<html lang="ja"><meta charset="utf-8"><p>${escaped}</p>`
    + `<a href="/admin/shipping?c=${encodeURIComponent(campaignId)}">戻る</a></html>`;
  return new Response(html, {
    status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
