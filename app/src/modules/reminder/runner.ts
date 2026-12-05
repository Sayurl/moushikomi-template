import { db, eq } from "void/db";
import { applications, campaigns, mailSettings } from "../core/schema";
import { MAIL_PROVIDERS, sendMail, type MailProviderId } from "../../mail";
import { manifest } from "./manifest";
import { modules } from "../../composition.generated";
import { reminderLog, reminderSettings } from "./schema";
import {
  eventReminderIsDue,
  isReminderStatus,
  parseUtcDate,
  paymentReminderSequence,
  reserveAndSend,
  type ReminderCandidate,
} from "./logic";

function provider(value: string | undefined): MailProviderId {
  return (MAIL_PROVIDERS as string[]).includes(value ?? "") ? value as MailProviderId : "none";
}

async function reserve(candidate: ReminderCandidate): Promise<boolean> {
  const [row] = await db
    .insert(reminderLog)
    .values({ applicationId: candidate.applicationId, kind: candidate.kind, seq: candidate.seq })
    .onConflictDoNothing()
    .returning({ id: reminderLog.id });
  return Boolean(row);
}

async function send(candidate: ReminderCandidate, campaignId: string): Promise<void> {
  const [settings] = await db
    .select({ replyTo: mailSettings.replyTo, provider: mailSettings.provider, mailFrom: mailSettings.mailFrom })
    .from(mailSettings)
    .where(eq(mailSettings.campaignId, campaignId));
  await sendMail(
    {
      to: candidate.email,
      subject: candidate.subject,
      text: candidate.text,
      ...(settings?.replyTo ? { replyTo: settings.replyTo } : {}),
    },
    { provider: provider(settings?.provider), from: settings?.mailFrom ?? null, purpose: `reminder_${candidate.kind}` },
  );
}

/** 決済モジュール（銀行振込など）が申込者に出す案内。振込先・金額・期限はここから入る */
async function paymentNotices(campaignId: string, receiptCode: string): Promise<string[]> {
  const notices = await Promise.all(modules.map((module) =>
    module.applicantNotice?.(campaignId, receiptCode) ?? Promise.resolve([])));
  return notices.flat();
}

/** 開催日時（UTC で保存）を、申込者向けに日本時間で表す */
function formatJst(value: string): string {
  const date = parseUtcDate(value);
  if (!date) return value;
  return date.toLocaleString("ja-JP", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric", weekday: "short",
    hour: "2-digit", minute: "2-digit",
  });
}

function paymentCandidate(
  app: { id: number; email: string; receiptCode: string },
  campaignName: string,
  seq: number,
  notices: string[],
): ReminderCandidate {
  return {
    applicationId: app.id,
    kind: "payment",
    seq,
    email: app.email,
    subject: `【入金のお願い】${campaignName}（受付番号 ${app.receiptCode}）`,
    text: [
      `${campaignName}のお申込みについて、まだご入金を確認できていません。`,
      "お手数ですが、入金のお手続きをお願いいたします。",
      "",
      `受付番号：${app.receiptCode}`,
      ...(notices.length ? ["", ...notices] : []),
      "",
      "すでにお支払い済みの場合は行き違いですので、ご了承ください。",
    ].join("\n"),
  };
}

function eventCandidate(
  app: { id: number; email: string; receiptCode: string },
  campaignName: string,
  eventAt: string,
): ReminderCandidate {
  return {
    applicationId: app.id,
    kind: "event",
    seq: 1,
    email: app.email,
    subject: `【開催のご案内】${campaignName}（受付番号 ${app.receiptCode}）`,
    text: [
      `${campaignName}の開催が近づいてきました。`,
      "当日のご参加をお待ちしています。",
      "",
      `受付番号：${app.receiptCode}`,
      `開催日時：${formatJst(eventAt)}`,
    ].join("\n"),
  };
}

/** 1回の Cron 実行。各候補は予約を先に取り、送信結果にかかわらず再送しない。 */
export async function runReminders(now = new Date()): Promise<void> {
  const settingsRows = await db.select().from(reminderSettings);
  for (const settings of settingsRows) {
    const [campaign] = await db
      .select({ name: campaigns.name })
      .from(campaigns)
      .where(eq(campaigns.id, settings.campaignId));
    if (!campaign) continue;

    const apps = await db
      .select({ id: applications.id, email: applications.email, receiptCode: applications.receiptCode, status: applications.status, createdAt: applications.createdAt })
      .from(applications)
      .where(eq(applications.campaignId, settings.campaignId));

    if (settings.paymentEnabled === 1) {
      for (const app of apps) {
        if (!isReminderStatus("payment", app.status)) continue;
        const seq = paymentReminderSequence(app.createdAt, now, settings.paymentAfterDays, settings.paymentMaxTimes);
        if (!seq) continue;
        const notices = await paymentNotices(settings.campaignId, app.receiptCode);
        const candidate = paymentCandidate(app, campaign.name, seq, notices);
        await reserveAndSend(candidate, reserve, (item) => send(item, settings.campaignId));
      }
    }

    if (settings.eventEnabled === 1 && settings.eventAt && eventReminderIsDue(settings.eventAt, now, settings.eventBeforeDays)) {
      for (const app of apps) {
        if (!isReminderStatus("event", app.status)) continue;
        const candidate = eventCandidate(app, campaign.name, settings.eventAt);
        await reserveAndSend(candidate, reserve, (item) => send(item, settings.campaignId));
      }
    }
  }
}
