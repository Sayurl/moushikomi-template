import { isDenied, requireCapability } from "../../../src/staff/authorize";
import { defineHandler } from "void";
import { db, eq } from "void/db";
import { shippingSettings } from "../../../src/modules/shipping/schema";
import { campaignForRequest } from "../../../src/campaigns";
import { shippingEnabled } from "../../../src/modules/shipping/enabled";

export const POST = defineHandler(async context => {
  const actor = await requireCapability(context, "settings.manage");
  if (isDenied(actor)) return actor;
  if (!shippingEnabled()) return new Response("Not found", { status: 404 });
  const campaign = await campaignForRequest(context);
  if (!campaign) return new Response("Not found", { status: 404 });
  const form = await context.req.formData();
  const value = (key: string) => String(form.get(key) ?? "").trim();
  const sender = {
    name: value("senderName"), postalCode: value("senderPostalCode"),
    address1: value("senderAddress1"), address2: value("senderAddress2"), phone: value("senderPhone"),
  };
  const itemName = value("itemName");
  const temperature = value("defaultTemperature");
  if (!sender.name || !sender.postalCode || !sender.address1 || !sender.phone || !itemName
    || !["normal", "refrigerated", "frozen"].includes(temperature)) {
    return errorPage("設定を確認してください。", 400, campaign.id);
  }
  const carrierOptions = Object.fromEntries([...form.entries()]
    .filter(([key, val]) => key.startsWith("option_") && typeof val === "string" && val.trim())
    .map(([key, val]) => [key.slice(7), String(val).trim()]));
  await db.insert(shippingSettings).values({
    campaignId: campaign.id, sender, itemName, carrierOptions, defaultTemperature: temperature,
  }).onConflictDoUpdate({
    target: shippingSettings.campaignId,
    set: { sender, itemName, carrierOptions, defaultTemperature: temperature },
  });
  const target = new URL("/admin/shipping?saved=1", context.req.url);
  target.searchParams.set("c", campaign.id);
  return Response.redirect(target, 303);
});

function errorPage(message: string, status: number, campaignId: string) {
  const html = `<html lang="ja"><meta charset="utf-8"><p>${message}</p>`
    + `<a href="/admin/shipping?c=${encodeURIComponent(campaignId)}">戻る</a></html>`;
  return new Response(html, {
    status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
