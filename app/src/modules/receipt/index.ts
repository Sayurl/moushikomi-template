import { and, db, desc, eq, isNull, sql } from "void/db";
import { applications, campaigns, mailSettings } from "../core/schema";
import type { ServerModule } from "../server-types";
import { MAIL_PROVIDERS, sendMail, type MailProviderId } from "../../mail";
import { publishedFields } from "../../form/revisions";
import {
  createReceiptSnapshot,
  hashReceiptToken,
  newReceiptToken,
  receiptNumberForId,
  type ReceiptLine,
  type ReceiptSnapshot,
} from "../../receipt";
import { manifest } from "./manifest";
import { receiptAccessTokens, receipts, receiptSettings } from "./schema";

export interface IssuedReceipt {
  id: number;
  receiptNumber: string;
  token: string;
  snapshot: ReceiptSnapshot;
}

async function sendDocumentLink(
  applicationId: number,
  issued: IssuedReceipt,
  origin: string | undefined,
): Promise<void> {
  if (!origin) return;
  const [application] = await db.select({ email: applications.email, campaignId: applications.campaignId, receiptCode: applications.receiptCode })
    .from(applications).where(eq(applications.id, applicationId));
  if (!application) return;
  const [campaign] = await db.select({ name: campaigns.name }).from(campaigns).where(eq(campaigns.id, application.campaignId));
  const [settings] = await db.select({
    replyTo: mailSettings.replyTo,
    provider: mailSettings.provider,
    mailFrom: mailSettings.mailFrom,
  }).from(mailSettings).where(eq(mailSettings.campaignId, application.campaignId));
  const provider = (MAIL_PROVIDERS as string[]).includes(settings?.provider ?? "")
    ? settings?.provider as MailProviderId
    : "cloudflare";
  const title = issued.snapshot.documentType === "receipt" ? "領収書" : "請求書";
  await sendMail({
    to: application.email,
    subject: `【${title}】${campaign?.name ?? "お申込み"}（${issued.receiptNumber}）`,
    text: [
      `${title}を発行しました。`,
      `受付番号：${application.receiptCode}`,
      "",
      `書類番号：${issued.receiptNumber}`,
      `公開リンク：${origin.replace(/\/$/, "")}/receipt/${issued.token}`,
      `保存期限：${issued.snapshot.retentionUntil}`,
    ].join("\n"),
    ...(settings?.replyTo ? { replyTo: settings.replyTo } : {}),
  }, {
    provider,
    from: settings?.mailFrom ?? null,
    purpose: issued.snapshot.documentType === "receipt" ? "receipt" : "invoice",
  });
}

interface PaymentRow {
  status: string;
  amount: number;
}

async function paymentFor(applicationId: number): Promise<PaymentRow | null> {
  // payments は決済モジュールの表。領収書単体（請求書のみ）も構成できるよう、無い場合は null にする。
  try {
    const rows = await db.all<PaymentRow>(sql`
      select status, amount from payments
      where application_id = ${applicationId}
      order by id desc limit 1
    `);
    return rows[0] ?? null;
  } catch {
    return null;
  }
}

function recipientName(payload: Record<string, string>, fields: Awaited<ReturnType<typeof publishedFields>>): string {
  const field = fields.find(candidate => candidate.role === "recipient_name");
  return (field ? payload[field.key] : undefined)
    || payload.name
    || payload.recipient_name
    || "申込者";
}

async function snapshotFor(applicationId: number, documentType: "receipt" | "invoice"): Promise<ReceiptSnapshot> {
  const [application] = await db.select().from(applications).where(eq(applications.id, applicationId));
  if (!application) throw new Error("RECEIPT_APPLICATION_NOT_FOUND");
  const [settings] = await db.select().from(receiptSettings).where(eq(receiptSettings.campaignId, application.campaignId));
  if (!settings) throw new Error("RECEIPT_SETTINGS_NOT_FOUND");

  const payment = await paymentFor(applicationId);
  if (documentType === "receipt" && payment?.status !== "paid") {
    throw new Error("RECEIPT_PAYMENT_REQUIRED");
  }
  if (payment && payment.amount !== settings.amountYen) {
    throw new Error("RECEIPT_PAYMENT_AMOUNT_MISMATCH");
  }

  const payload = (application.payload ?? {}) as Record<string, string>;
  const fields = await publishedFields();
  const line: ReceiptLine = {
    description: settings.itemName,
    amountYen: settings.amountYen,
    taxRate: settings.taxRate === 8 ? 8 : 10,
    quantity: 1,
  };
  return createReceiptSnapshot({
    documentType,
    recipientName: recipientName(payload, fields),
    issuerName: settings.issuerName,
    issuerAddress: settings.issuerAddress ?? undefined,
    registrationNumber: settings.registrationNumber,
    registrationDate: settings.registrationDate,
    transactionDate: application.createdAt,
    lines: [line],
    simplifiedInvoice: settings.simplifiedInvoice === 1,
  });
}

/** 発行済みの内容を再計算せず、スナップショットとして保存する。 */
export async function issueDocument(
  applicationId: number,
  documentType: "receipt" | "invoice",
  relatedReceiptNumber: string | null = null,
): Promise<IssuedReceipt> {
  const snapshot = await snapshotFor(applicationId, documentType);
  const [application] = await db.select({
    campaignId: applications.campaignId,
    receiptCode: applications.receiptCode,
  }).from(applications).where(eq(applications.id, applicationId));
  if (!application) throw new Error("RECEIPT_APPLICATION_NOT_FOUND");

  const token = newReceiptToken();
  const provisionalNumber = `PENDING-${token.slice(0, 16)}`;
  const inserted = await db.insert(receipts).values({
    receiptNumber: provisionalNumber,
    campaignId: application.campaignId,
    // 外部キーを張らないため、申込削除後もこの値は写しの由来として残る。
    applicationId,
    receiptCode: application.receiptCode,
    documentType,
    recipientName: snapshot.recipientName,
    issuerName: snapshot.issuerName,
    issuerAddress: snapshot.issuerAddress ?? null,
    registrationNumber: snapshot.registrationNumber,
    registrationDate: snapshot.registrationDate,
    qualified: snapshot.qualified ? 1 : 0,
    simplifiedInvoice: snapshot.simplifiedInvoice ? 1 : 0,
    transactionDate: snapshot.transactionDate,
    amountYen: snapshot.amountYen,
    lines: snapshot.lines,
    taxSummaries: snapshot.taxSummaries,
    relatedReceiptNumber,
    retentionUntil: snapshot.retentionUntil,
  }).returning({ id: receipts.id });
  const row = inserted[0];
  if (!row) throw new Error("RECEIPT_INSERT_FAILED");
  const receiptNumber = receiptNumberForId(row.id, snapshot.transactionDate);
  await db.update(receipts).set({ receiptNumber }).where(eq(receipts.id, row.id));
  await db.insert(receiptAccessTokens).values({ receiptId: row.id, tokenHash: await hashReceiptToken(token) });
  return { id: row.id, receiptNumber, token, snapshot };
}

/** 領収書の写しを作る。同じ申込に請求書があっても別の番号で記録する。 */
export async function issueReceipt(applicationId: number): Promise<IssuedReceipt> {
  return issueDocument(applicationId, "receipt");
}

export async function issueInvoice(applicationId: number): Promise<IssuedReceipt> {
  return issueDocument(applicationId, "invoice");
}

export async function regenerateReceiptToken(receiptId: number): Promise<{ receiptId: number; token: string }> {
  const [receipt] = await db.select({ id: receipts.id }).from(receipts).where(eq(receipts.id, receiptId));
  if (!receipt) throw new Error("RECEIPT_NOT_FOUND");
  const token = newReceiptToken();
  const now = new Date().toISOString();
  await db.batch([
    db.update(receiptAccessTokens).set({ revokedAt: now }).where(and(
      eq(receiptAccessTokens.receiptId, receiptId),
      isNull(receiptAccessTokens.revokedAt),
    )),
    db.insert(receiptAccessTokens).values({ receiptId, tokenHash: await hashReceiptToken(token) }),
  ]);
  return { receiptId, token };
}

export async function receiptByToken(token: string) {
  const [access] = await db.select({ receiptId: receiptAccessTokens.receiptId })
    .from(receiptAccessTokens)
    .where(and(eq(receiptAccessTokens.tokenHash, await hashReceiptToken(token)), isNull(receiptAccessTokens.revokedAt)));
  if (!access) return null;
  const [receipt] = await db.select().from(receipts).where(eq(receipts.id, access.receiptId));
  return receipt ?? null;
}

export async function recentReceipts(limit = 100) {
  return db.select().from(receipts).orderBy(desc(receipts.id)).limit(limit);
}

const receipt: ServerModule = {
  manifest,
  async afterAccept({ applicationId, origin }) {
    try {
      const issued = await issueInvoice(applicationId);
      await sendDocumentLink(applicationId, issued, origin);
    } catch (error) {
      console.error("[receipt] invoice issue failed", error instanceof Error ? error.message : "UNKNOWN");
    }
  },
  async onStatusChange({ applicationId, to, origin }) {
    try {
      if (to === "shipped") {
        if (!origin) return;
        const [latest] = await db.select().from(receipts)
          .where(eq(receipts.applicationId, applicationId)).orderBy(desc(receipts.id)).limit(1);
        if (latest) {
          // 生トークンは復元できないため、発送時は既存のリンクを再発行して渡す。
          const regenerated = await regenerateReceiptToken(latest.id);
          await sendDocumentLink(applicationId, {
            id: latest.id,
            receiptNumber: latest.receiptNumber,
            token: regenerated.token,
            snapshot: {
              documentType: latest.documentType,
              recipientName: latest.recipientName,
              issuerName: latest.issuerName,
              issuerAddress: latest.issuerAddress ?? undefined,
              registrationNumber: latest.registrationNumber,
              registrationDate: latest.registrationDate,
              transactionDate: latest.transactionDate,
              lines: latest.lines,
              simplifiedInvoice: latest.simplifiedInvoice === 1,
              amountYen: latest.amountYen,
              taxSummaries: latest.taxSummaries,
              qualified: latest.qualified === 1,
              retentionUntil: latest.retentionUntil,
            },
          }, origin);
        }
        return;
      }
      if (to !== "paid") return;
      // Webhook が paid にした直後だけ発行する。失敗しても入金状態は取り消さない。
      const [existing] = await db.select({ id: receipts.id }).from(receipts).where(and(
        eq(receipts.applicationId, applicationId),
        eq(receipts.documentType, "receipt"),
      )).limit(1);
      if (existing) return;
      const issued = await issueReceipt(applicationId);
      await sendDocumentLink(applicationId, issued, origin);
    } catch (error) {
      console.error("[receipt] automatic issue failed", error instanceof Error ? error.message : "UNKNOWN");
    }
  },
  async describe() {
    return ["領収書・請求書を発行できます。発行済みの写しは申込データと分けて7年間保存します。"];
  },
};

export default receipt;
