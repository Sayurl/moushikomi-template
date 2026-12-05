import { and, db, desc, eq, isNull } from "void/db";
import { applications, campaigns, mailSettings, payments } from "../core/schema";
import type { ServerModule } from "../server-types";
import { sendMail, type MailProviderId } from "../../mail";
import { publishedFields } from "../../form/revisions";
import {
  createReceiptSnapshot,
  hashReceiptToken,
  newReceiptToken,
  receiptNumberForId,
  receiptMailProvider,
  type ReceiptLine,
  type ReceiptSnapshot,
  validatePaidPayment,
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
  const [application] = await db.select({
    email: applications.email, campaignId: applications.campaignId,
    receiptCode: applications.receiptCode,
  })
    .from(applications).where(eq(applications.id, applicationId));
  if (!application) return;
  const [campaign] = await db.select({ name: campaigns.name }).from(campaigns)
    .where(eq(campaigns.id, application.campaignId));
  const [settings] = await db.select({
    replyTo: mailSettings.replyTo,
    provider: mailSettings.provider,
    mailFrom: mailSettings.mailFrom,
  }).from(mailSettings).where(eq(mailSettings.campaignId, application.campaignId));
  const providerId = receiptMailProvider(settings?.provider);
  const provider = providerId === "none" ? "none" : providerId as MailProviderId;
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
  paidAmount: number | null;
  paidAt: string | null;
}

async function paymentFor(applicationId: number): Promise<PaymentRow | null> {
  const [payment] = await db.select({
    status: payments.status,
    amount: payments.amount,
    paidAmount: payments.paidAmount,
    paidAt: payments.paidAt,
  }).from(payments).where(eq(payments.applicationId, applicationId))
    .orderBy(desc(payments.id)).limit(1);
  return payment ?? null;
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
  const [settings] = await db.select().from(receiptSettings)
    .where(eq(receiptSettings.campaignId, application.campaignId));
  if (!settings) throw new Error("RECEIPT_SETTINGS_NOT_FOUND");

  const payment = await paymentFor(applicationId);
  const [campaign] = await db.select({ priceYen: campaigns.priceYen }).from(campaigns)
    .where(eq(campaigns.id, application.campaignId));
  const amountYen = payment?.amount ?? campaign?.priceYen;
  if (amountYen === undefined || amountYen === null) {
    throw new Error("RECEIPT_AMOUNT_NOT_CONFIGURED");
  }
  if (documentType === "receipt") {
    const paymentCheck = validatePaidPayment(payment);
    if (!paymentCheck.ok) throw new Error(paymentCheck.error);
  }

  const payload = (application.payload ?? {}) as Record<string, string>;
  const fields = await publishedFields(application.campaignId);
  const line: ReceiptLine = {
    description: settings.itemName,
    amountYen,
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
    transactionDate: documentType === "receipt" ? payment!.paidAt! : application.createdAt,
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
  const issuedAt = new Date().toISOString();
  const snapshot = await snapshotFor(applicationId, documentType);
  snapshot.issuedAt = issuedAt;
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
    .where(and(
      eq(receiptAccessTokens.tokenHash, await hashReceiptToken(token)),
      isNull(receiptAccessTokens.revokedAt),
    ));
  if (!access) return null;
  const [receipt] = await db.select().from(receipts).where(eq(receipts.id, access.receiptId));
  return receipt ?? null;
}

export async function recentReceipts(limit = 100) {
  return db.select().from(receipts).orderBy(desc(receipts.id)).limit(limit);
}

const receipt: ServerModule = {
  manifest,
  async copyCampaignSettings(fromId, toId) {
    const [settings] = await db.select().from(receiptSettings).where(eq(receiptSettings.campaignId, fromId));
    if (settings) await db.insert(receiptSettings).values({ ...settings, campaignId: toId });
  },
  async removeCampaignSettings(campaignId) {
    await db.delete(receiptSettings).where(eq(receiptSettings.campaignId, campaignId));
  },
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
              issuedAt: latest.issuedAt,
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
    return [
      "領収書・請求書を発行できます。発行済みの写しは申込データと分けて",
      "法令上必要な期間保存します。",
    ];
  },
};

export default receipt;
