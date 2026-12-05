import type { Status } from "../../status/flow";

/**
 * 送り状データを作れる申込の状態。
 * - 流れに「入金済」「製作中」があればその2つ（入金前は出さない）。無ければ、発送済・完了・キャンセル以外
 * - 発送済も含める：分割発送の2回目以降の出荷を作れるように（完了・キャンセルは含めない）
 */
export function shippableStatuses(flow: readonly Status[]): string[] {
  const base: string[] = flow.includes("paid") || flow.includes("in_production")
    ? ["paid", "in_production"]
    : flow.filter((status) => !["shipped", "completed", "cancelled"].includes(status));
  return [...base, "shipped"];
}
