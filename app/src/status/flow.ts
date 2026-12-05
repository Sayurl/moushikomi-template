/**
 * 申込の状態の語彙と「流れ」（docs/design-brief3.md の2）。
 * 語彙は背骨が固定で持つ上位集合。店舗はキャンペーンごとに、その部分列を流れとして選ぶ。
 * 流れに無い状態は画面に出さず、サーバーも拒否する。cancelled はどの流れでも使える終端。
 */
export const STATUSES = [
  "received",
  "confirmed",
  "awaiting_payment",
  "paid",
  "in_production",
  "shipped",
  "accepted",
  "completed",
  "cancelled",
] as const;

export type Status = (typeof STATUSES)[number];

export const STATUS_LABEL: Record<Status, string> = {
  received: "受付",
  confirmed: "確認済み",
  awaiting_payment: "未入金",
  paid: "入金済",
  in_production: "製作中",
  shipped: "発送済",
  accepted: "確定",
  completed: "完了",
  cancelled: "キャンセル",
};

/** プリセットごとの既定の流れ */
export const DEFAULT_FLOWS = {
  /** イベント・シンプルな申込 */
  application: ["received", "confirmed", "accepted"],
  /** 決済つきの申込（カード決済などで入金を待つ） */
  paid_application: ["received", "awaiting_payment", "paid", "accepted"],
  /** 受注販売・直販 */
  sales: ["received", "awaiting_payment", "paid", "in_production", "shipped", "completed"],
} as const satisfies Record<string, readonly Status[]>;

export const DEFAULT_FLOW: readonly Status[] = DEFAULT_FLOWS.application;

export function isStatus(value: unknown): value is Status {
  return typeof value === "string" && (STATUSES as readonly string[]).includes(value);
}

/**
 * 流れの検査：2〜8個、重複なし、received で始まる、cancelled は含めない（常に使える終端として別扱い）
 */
export function validateFlow(flow: unknown): { ok: true; flow: Status[] } | { ok: false; error: string } {
  if (!Array.isArray(flow)) return { ok: false, error: "状態の流れの形が正しくありません" };
  if (flow.length < 2 || flow.length > 8) return { ok: false, error: "状態は2つ以上8つ以下にしてください" };
  if (!flow.every(isStatus)) return { ok: false, error: "使えない状態が含まれています" };
  if (new Set(flow).size !== flow.length) return { ok: false, error: "同じ状態が2回含まれています" };
  if (flow[0] !== "received") return { ok: false, error: "最初の状態は「受付」にしてください" };
  if (flow.includes("cancelled")) return { ok: false, error: "「キャンセル」はいつでも使えるので、流れに入れないでください" };
  return { ok: true, flow: flow as Status[] };
}

/** 保存されている流れ（JSON 文字列）を読む。壊れていれば既定の流れ */
export function parseFlow(json: string | null | undefined): Status[] {
  if (!json) return [...DEFAULT_FLOW];
  try {
    const checked = validateFlow(JSON.parse(json));
    return checked.ok ? checked.flow : [...DEFAULT_FLOW];
  } catch {
    return [...DEFAULT_FLOW];
  }
}

/** その流れで選べる状態（流れ＋キャンセル）。いまの状態が流れの外（流れを変えた後など）なら、それも残す */
export function selectableStatuses(flow: readonly Status[], current?: string): Status[] {
  const list: Status[] = [...flow, "cancelled"];
  if (current && isStatus(current) && !list.includes(current)) list.unshift(current);
  return list;
}

/** 遷移の可否。流れの中のどの状態へも移れる（店主の訂正を許す）。同じ状態への遷移は不要なので拒否 */
export function canTransition(flow: readonly Status[], from: string, to: string): { ok: true } | { ok: false; error: string } {
  if (!isStatus(to)) return { ok: false, error: "使えない状態です" };
  if (from === to) return { ok: false, error: "すでにその状態です" };
  if (to !== "cancelled" && !flow.includes(to)) return { ok: false, error: "このキャンペーンでは使わない状態です" };
  return { ok: true };
}
