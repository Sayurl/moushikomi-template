import type { TrackingRow } from "./carriers/types";

export interface PendingReference {
  receiptCode: string;
  applicationId: number;
  shipmentId: number;
  status: string;
  carrier: string;
  shipmentStatus?: string;
  campaignName?: string;
}

export type Reconciliation =
  | { ok: true; row: TrackingRow; applicationId: number; shipmentId: number; additional: boolean }
  | { ok: false; row: TrackingRow; reason: string };

export function reconcileTrackingRows(rows: TrackingRow[], pending: PendingReference[], carrier: string) {
  const available = new Map<string, PendingReference[]>();
  for (const ref of pending) {
    const refs = available.get(ref.receiptCode) ?? [];
    refs.push(ref);
    available.set(ref.receiptCode, refs);
  }
  return rows.map((row): Reconciliation => {
    if (!row.orderRef) return { ok: false, row, reason: "受付番号がありません" };
    const refs = available.get(row.orderRef);
    if (!refs?.length) {
      return {
        ok: false,
        row,
        reason: "申込または送り状番号の未発行データがありません",
      };
    }
    // 発送済の申込でも、未発行（pending）の出荷が残っていれば分割発送の2回目以降として受け付ける
    const alreadyShipped = refs.some(ref => ["shipped", "completed"].includes(ref.status));
    const refIndex = refs.findIndex(ref => ref.carrier === carrier && ref.shipmentStatus === "pending");
    if (refIndex < 0) {
      if (alreadyShipped) return { ok: false, row, reason: "すでに発送済みです" };
      const reason = refs.some(ref => ref.carrier === carrier)
        ? "送り状番号の未発行データがありません"
        : "配送会社が一致しません";
      return { ok: false, row, reason };
    }
    const [ref] = refs.splice(refIndex, 1);
    return { ok: true, row, applicationId: ref.applicationId, shipmentId: ref.shipmentId, additional: alreadyShipped };
  });
}
