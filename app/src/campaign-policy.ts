export type CampaignRevision = { status: string; id: number };
export const CAMPAIGN_SLUG_PATTERN = /^[a-z0-9-]{3,32}$/;

export function validCampaignId(value: unknown): value is string {
  return typeof value === "string" && CAMPAIGN_SLUG_PATTERN.test(value);
}

export function publicCampaignChoice(openCampaigns: { id: string; name: string }[]) {
  if (openCampaigns.length === 0) return { kind: "empty" as const };
  if (openCampaigns.length === 1) return { kind: "single" as const, id: openCampaigns[0].id };
  return { kind: "list" as const, campaigns: openCampaigns };
}

export function campaignPriceEditable(moduleIds: string[]): boolean {
  return moduleIds.some(id => id === "stripe" || id === "bank-transfer");
}

export const UNLIMITED_CAPACITY = Number.MAX_SAFE_INTEGER;

export type CapacityInputResult =
  | { ok: true; capacity: number | null }
  | { ok: false; error: string };

export function parseCapacityInput(value: unknown, receivedCount: number): CapacityInputResult {
  if (value === "") return { ok: true, capacity: null };
  if (typeof value !== "string" || !/^\d+$/.test(value)) {
    return { ok: false, error: "定員は1以上の整数で入力してください。" };
  }
  const capacity = Number(value);
  if (!Number.isSafeInteger(capacity) || capacity < 1) {
    return { ok: false, error: "定員は1以上の整数で入力してください。" };
  }
  if (capacity < receivedCount) {
    return { ok: false, error: `定員は受付済みの${receivedCount}件より小さくできません。` };
  }
  return { ok: true, capacity };
}

/** Convert an HTML datetime-local value using the browser's local UTC offset. */
export function localDateTimeToUtc(value: string, offsetMinutes: number): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match || !Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 24 * 60) return null;
  const [, year, month, day, hour, minute] = match;
  const local = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), Number(hour), Number(minute)));
  if (local.getUTCFullYear() !== Number(year) || local.getUTCMonth() !== Number(month) - 1
    || local.getUTCDate() !== Number(day) || local.getUTCHours() !== Number(hour)
    || local.getUTCMinutes() !== Number(minute)) return null;
  return new Date(local.getTime() + offsetMinutes * 60_000).toISOString().slice(0, 19).replace("T", " ");
}

export type DeadlineInputResult = { ok: true; deadline: string | null } | { ok: false };

export function parseDeadlineInput(localValue: unknown, offsetValue: unknown): DeadlineInputResult {
  if (localValue === "") return { ok: true, deadline: null };
  if (typeof localValue !== "string" || typeof offsetValue !== "string"
    || !/^-?\d+$/.test(offsetValue)) return { ok: false };
  const deadline = localDateTimeToUtc(localValue, Number(offsetValue));
  return deadline ? { ok: true, deadline } : { ok: false };
}

export function validUtcDateTime(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(value)) return false;
  const date = new Date(`${value.replace(" ", "T")}Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 19).replace("T", " ") === value;
}

export function publishedRevisionForCopy<T extends CampaignRevision>(rows: T[]): T | null {
  return rows.filter(row => row.status === "published").sort((a, b) => b.id - a.id)[0] ?? null;
}

export function reminderSettingsForCopy<T extends { eventAt: string | null; eventEnabled: number }>(row: T): T {
  return { ...row, eventAt: null, eventEnabled: 0 };
}
