export type ReminderKind = "payment" | "event";

export function isReminderStatus(kind: ReminderKind, status: string): boolean {
  return kind === "payment"
    ? status === "awaiting_payment"
    : ["confirmed", "paid", "accepted"].includes(status);
}

export interface ReminderCandidate {
  applicationId: number;
  kind: ReminderKind;
  seq: number;
  email: string;
  subject: string;
  text: string;
}

/** SQLite の UTC datetime と ISO 8601 のどちらも受け付ける。 */
export function parseUtcDate(value: string): Date | null {
  const normalized = value.includes("T") ? value : `${value.replace(" ", "T")}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function paymentReminderSequence(
  createdAt: string,
  now: Date,
  afterDays: number,
  maxTimes: number,
): number | null {
  if (!Number.isInteger(afterDays) || afterDays <= 0 || !Number.isInteger(maxTimes) || maxTimes <= 0) return null;
  const created = parseUtcDate(createdAt);
  if (!created || now.getTime() < created.getTime()) return null;
  const elapsedDays = Math.floor((now.getTime() - created.getTime()) / 86_400_000);
  const sequence = Math.floor(elapsedDays / afterDays);
  if (sequence < 1 || sequence > maxTimes) return null;
  return sequence;
}

export function eventReminderIsDue(
  eventAt: string,
  now: Date,
  beforeDays: number,
): boolean {
  if (!Number.isInteger(beforeDays) || beforeDays < 0) return false;
  const event = parseUtcDate(eventAt);
  if (!event) return false;
  const dueAt = event.getTime() - beforeDays * 86_400_000;
  return now.getTime() >= dueAt && now.getTime() < event.getTime();
}

/** 予約に成功した候補だけを送る。送信側が mail_log を記録する。 */
export async function reserveAndSend(
  candidate: ReminderCandidate,
  reserve: (candidate: ReminderCandidate) => Promise<boolean>,
  send: (candidate: ReminderCandidate) => Promise<unknown>,
): Promise<{ sent: boolean; reserved: boolean }> {
  const reserved = await reserve(candidate);
  if (!reserved) return { sent: false, reserved: false };
  await send(candidate);
  return { sent: true, reserved: true };
}

export function reminderDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}
