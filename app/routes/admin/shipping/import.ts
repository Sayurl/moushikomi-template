import { and, db, eq } from "void/db";
import { applications, shipments } from "../../../src/modules/core/schema";
import { isDenied, requireCapability } from "../../../src/staff/authorize";
import { defineHandler } from "void";
import { decodeCarrierFile } from "../../../src/modules/shipping/encoding";
import { parseJapanPostIssued, parseSagawaIssued, parseYamatoB2Issued } from "../../../src/modules/shipping/carriers";
import { reconcileTrackingRows } from "../../../src/modules/shipping/reconcile";
import { notifyIssuedShipments } from "../../../src/modules/shipping";
import { changeStatus, campaignFlow } from "../../../src/status/change";
import { canTransition } from "../../../src/status/flow";
import { CAMPAIGN_ID } from "../../../src/form/revisions";
import { shippingEnabled } from "../../../src/modules/shipping/enabled";

export const POST = defineHandler(async context => {
  const actor = await requireCapability(context, "shipping.manage");
  if (isDenied(actor)) return actor;
  if (!shippingEnabled()) return new Response("Not found", { status: 404 });
  const form = await context.req.formData();
  const carrier = String(form.get("carrier") ?? "");
  const file = form.get("file");
  if (!(file instanceof File) || !["yamato", "sagawa", "japanpost"].includes(carrier)) {
    return resultPage(0, [{
      orderRef: "", trackingNumber: "", reason: "配送会社またはファイルを確認してください",
    }], 400);
  }
  let parsed: { rows: { orderRef: string; trackingNumber: string }[]; errors: string[] };
  try {
    const decoded = decodeCarrierFile(new Uint8Array(await file.arrayBuffer()));
    parsed = carrier === "yamato" ? parseYamatoB2Issued(decoded)
      : carrier === "sagawa" ? parseSagawaIssued(decoded) : parseJapanPostIssued(decoded);
  } catch {
    return resultPage(0, [{
      orderRef: "", trackingNumber: "", reason: "ファイルを読み取れませんでした",
    }], 400);
  }
  const apps = await db.select().from(applications).where(eq(applications.campaignId, CAMPAIGN_ID));
  const shipmentRows = await db.select().from(shipments);
  const appById = new Map(apps.map(app => [app.id, app]));
  const refs = shipmentRows.flatMap(shipment => {
    const app = appById.get(shipment.applicationId);
    return app ? [{
      receiptCode: app.receiptCode, applicationId: app.id, shipmentId: shipment.id,
      status: app.status, carrier: shipment.carrier, shipmentStatus: shipment.status,
    }] : [];
  });
  const matched = reconcileTrackingRows(parsed.rows, refs, carrier);
  const unmatched = [
    ...matched.filter(item => !item.ok).map(item => ({
      orderRef: item.row.orderRef, trackingNumber: item.row.trackingNumber, reason: item.reason,
    })),
    ...parsed.errors.map(error => ({ orderRef: "", trackingNumber: "", reason: error })),
  ];
  let applied = 0;
  const flow = await campaignFlow(CAMPAIGN_ID);
  type MatchedRow = Extract<typeof matched[number], { ok: true }>;
  const groups = new Map<number, MatchedRow[]>();
  for (const item of matched) {
    if (!item.ok) continue;
    const group = groups.get(item.applicationId) ?? [];
    group.push(item);
    groups.set(item.applicationId, group);
  }
  for (const [applicationId, group] of groups) {
    const app = appById.get(applicationId)!;
    if (group.every(item => item.additional)) {
      // 分割発送の2回目以降：状態はすでに発送済なので変えず、番号を入れてお知らせだけ送る
      for (const item of group) await issueShipment(item.shipmentId, item.row.trackingNumber);
      await notifyIssuedShipments(CAMPAIGN_ID, applicationId);
      applied += group.length;
      continue;
    }
    const allowed = canTransition(flow, app.status, "shipped");
    if (!allowed.ok) {
      for (const item of group) unmatched.push({
        orderRef: item.row.orderRef, trackingNumber: item.row.trackingNumber, reason: allowed.error,
      });
      continue;
    }
    for (const item of group) await issueShipment(item.shipmentId, item.row.trackingNumber);
    const changed = await changeStatus(CAMPAIGN_ID, applicationId, "shipped", "import", {
      origin: new URL(context.req.url).origin,
    });
    if (changed.ok) {
      applied += group.length;
    } else {
      for (const item of group) {
        await db.update(shipments).set({ status: "pending", trackingNumber: null, issuedAt: null })
          .where(and(eq(shipments.id, item.shipmentId), eq(shipments.status, "issued")));
        unmatched.push({ orderRef: item.row.orderRef, trackingNumber: item.row.trackingNumber, reason: changed.error });
      }
    }
  }
  return resultPage(applied, unmatched, 200);
});

async function issueShipment(shipmentId: number, trackingNumber: string): Promise<void> {
  await db.update(shipments).set({
    status: "issued", trackingNumber, issuedAt: new Date().toISOString(),
  }).where(and(eq(shipments.id, shipmentId), eq(shipments.status, "pending")));
}

function resultPage(
  applied: number,
  rows: { orderRef: string; trackingNumber: string; reason: string }[],
  status: number,
) {
  const escape = (value: string) => value.replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  const details = rows.length
    ? `<h2>照合できなかった行</h2><ul>${rows.map(row =>
      `<li>${escape(row.orderRef)} ${escape(row.trackingNumber)}：${escape(row.reason)}</li>`).join("")}</ul>`
    : "";
  const html = `<html lang="ja"><meta charset="utf-8">`
    + `<meta name="viewport" content="width=device-width,initial-scale=1"><title>取込結果</title>`
    + `<main><h1>送り状番号の取込結果</h1><p>${applied}件を反映しました。</p>`
    + `${details}<a href="/admin/shipping">配送へ戻る</a></main></html>`;
  return new Response(html, {
    status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" },
  });
}
