import { env } from "void/env";
import { and, db, eq } from "void/db";
import { applicationEvents, applications, campaigns, payments } from "../core/schema";
import type { ServerModule } from "../server-types";
import { changeStatus } from "../../status/change";
import { createCheckoutSession } from "./api";
import { manifest } from "./manifest";
import { stripeSettings } from "./schema";

function errorCode(error: unknown): string {
  if (error instanceof Error && /^STRIPE_[A-Z0-9_]+$/.test(error.message)) return error.message;
  return "STRIPE_UNKNOWN";
}

const stripe: ServerModule = {
  manifest,
  async copyCampaignSettings(fromId, toId) {
    const [settings] = await db.select().from(stripeSettings).where(eq(stripeSettings.campaignId, fromId));
    if (settings) await db.insert(stripeSettings).values({ ...settings, campaignId: toId });
  },
  async removeCampaignSettings(campaignId) {
    await db.delete(stripeSettings).where(eq(stripeSettings.campaignId, campaignId));
  },
  async paymentRedirect(application, { origin }) {
    try {
      const secretKey = env.STRIPE_SECRET_KEY as string | undefined;
      if (!secretKey) {
        console.error("[stripe] checkout failed", "STRIPE_MISSING_SECRET_KEY");
        return null;
      }
      const [settings] = await db.select().from(stripeSettings)
        .where(eq(stripeSettings.campaignId, application.campaignId));
      const [campaign] = await db.select({ priceYen: campaigns.priceYen }).from(campaigns)
        .where(eq(campaigns.id, application.campaignId));
      if (!settings || !campaign?.priceYen) {
        console.error("[stripe] checkout failed", "STRIPE_SETTINGS_NOT_FOUND");
        return null;
      }
      const session = await createCheckoutSession(secretKey, {
        productName: settings.productName,
        amountYen: campaign.priceYen,
        email: application.email,
        receiptCode: application.receiptCode,
        applicationId: application.applicationId,
        origin,
      });
      if (!session.url) throw new Error("STRIPE_INVALID_RESPONSE");
      await db.insert(payments).values({
        applicationId: application.applicationId,
        method: "stripe",
        externalRef: session.id,
        amount: campaign.priceYen,
        status: "created",
      });
      await changeStatus(application.campaignId, application.applicationId, "awaiting_payment", "stripe");
      return session.url;
    } catch (error) {
      console.error("[stripe] checkout failed", errorCode(error));
      return null;
    }
  },
  async describe(campaignId) {
    const [campaign] = await db.select({ priceYen: campaigns.priceYen })
      .from(campaigns).where(eq(campaigns.id, campaignId));
    return campaign?.priceYen ? [`お支払い：${campaign.priceYen}円（カード決済）`] : [];
  },
};

export async function markPaymentPaid(sessionId: string, applicationId: number, origin?: string): Promise<void> {
  const [payment] = await db.select({
    id: payments.id, status: payments.status, amount: payments.amount,
  }).from(payments)
    .where(and(
      eq(payments.externalRef, sessionId), eq(payments.applicationId, applicationId), eq(payments.method, "stripe"),
    ));
  if (!payment || payment.status !== "created") return;
  const updated = await db.update(payments).set({ status: "paid", paidAmount: payment.amount,
    paidAt: new Date().toISOString() })
    .where(and(eq(payments.id, payment.id), eq(payments.status, "created"))).returning({ id: payments.id });
  if (!updated.length) return;
  const [application] = await db.select({ campaignId: applications.campaignId })
    .from(applications).where(eq(applications.id, applicationId));
  if (application) await changeStatus(application.campaignId, applicationId, "paid", "stripe", { origin });
}

/**
 * 照合に失敗した入金の通知を、その申込の監査ログに残す（店主が気づけるように。Stripe へは 200 を返すので再送されない）
 */
async function recordPaymentMismatch(applicationId: number, code: string): Promise<void> {
  console.error("[stripe] webhook rejected", code);
  try {
    const [exists] = await db.select({ id: applications.id }).from(applications)
      .where(eq(applications.id, applicationId));
    if (!exists) return;
    await db.insert(applicationEvents).values({
      applicationId,
      kind: "payment_mismatch",
      fromValue: null,
      toValue: code,
      actor: "stripe",
    });
  } catch {
    console.error("[stripe] mismatch record failed", "STRIPE_MISMATCH_RECORD_FAILED");
  }
}

export async function validatePaymentSession(
  sessionId: string,
  applicationId: number,
  amountTotal: unknown,
  currency: unknown,
  clientReferenceId: unknown,
): Promise<boolean> {
  if (currency !== "jpy") {
    await recordPaymentMismatch(applicationId, "STRIPE_PAYMENT_CURRENCY_MISMATCH");
    return false;
  }

  const [payment] = await db.select({ amount: payments.amount }).from(payments)
    .where(and(eq(payments.externalRef, sessionId), eq(payments.applicationId, applicationId)));
  if (!payment) {
    await recordPaymentMismatch(applicationId, "STRIPE_PAYMENT_NOT_FOUND");
    return false;
  }
  if (amountTotal !== payment.amount) {
    await recordPaymentMismatch(applicationId, "STRIPE_PAYMENT_AMOUNT_MISMATCH");
    return false;
  }

  const [application] = await db.select({ receiptCode: applications.receiptCode })
    .from(applications).where(eq(applications.id, applicationId));
  if (!application || clientReferenceId !== application.receiptCode) {
    await recordPaymentMismatch(applicationId, "STRIPE_RECEIPT_MISMATCH");
    return false;
  }
  return true;
}

export async function markPaymentExpired(sessionId: string): Promise<void> {
  await db.update(payments).set({ status: "expired" }).where(and(
    eq(payments.externalRef, sessionId),
    eq(payments.status, "created"),
  ));
}

export default stripe;
