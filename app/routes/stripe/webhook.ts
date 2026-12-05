import { defineHandler } from "void";
import { db, eq } from "void/db";
import { env } from "void/env";
import { stripeEvents } from "../../src/modules/stripe/schema";
import {
  markPaymentExpired,
  markPaymentPaid,
  validatePaymentSession,
} from "../../src/modules/stripe";
import { verifyStripeSignature } from "../../src/modules/stripe/webhook";

interface StripeEvent {
  id: string;
  type: string;
  data?: { object?: Record<string, unknown> };
}

export const POST = defineHandler(async (c) => {
  const secret = env.STRIPE_WEBHOOK_SECRET as string | undefined;
  const signature = c.req.header("stripe-signature") ?? "";
  const payload = await c.req.text();
  if (!secret || !(await verifyStripeSignature(
    payload,
    signature,
    secret,
    Math.floor(Date.now() / 1000),
  ))) return new Response("Invalid signature", { status: 400 });

  let event: StripeEvent;
  try {
    event = JSON.parse(payload) as StripeEvent;
  } catch {
    return new Response("Invalid event", { status: 400 });
  }
  if (!event || typeof event.id !== "string" || typeof event.type !== "string") {
    return new Response("Invalid event", { status: 400 });
  }

  const inserted = await db.insert(stripeEvents)
    .values({ eventId: event.id, type: event.type })
    .onConflictDoNothing()
    .returning({ eventId: stripeEvents.eventId });
  if (inserted.length === 0) return new Response("OK", { status: 200 });

  try {
    await processEvent(event, new URL(c.req.url).origin);
  } catch {
    console.error("[stripe] webhook failed", "STRIPE_WEBHOOK_PROCESSING_FAILED");
    try {
      await db.delete(stripeEvents).where(eq(stripeEvents.eventId, event.id));
    } catch {
      console.error("[stripe] webhook failed", "STRIPE_WEBHOOK_EVENT_CLEANUP_FAILED");
    }
    return new Response("Retry", { status: 500 });
  }
  return new Response("OK", { status: 200 });
});

async function processEvent(event: StripeEvent, origin: string): Promise<void> {
  const session = event.data?.object;
  if (event.type === "checkout.session.completed" && session?.payment_status === "paid") {
    const sessionId = typeof session.id === "string" ? session.id : "";
    const applicationId = Number((session.metadata as Record<string, unknown> | undefined)?.application_id);
    if (!sessionId || !Number.isSafeInteger(applicationId) || applicationId <= 0) return;
    const valid = await validatePaymentSession(
      sessionId,
      applicationId,
      session.amount_total,
      session.currency,
      session.client_reference_id,
    );
    if (valid) await markPaymentPaid(sessionId, applicationId, origin);
  } else if (event.type === "checkout.session.expired") {
    const sessionId = typeof session?.id === "string" ? session.id : "";
    if (sessionId) await markPaymentExpired(sessionId);
  }
}
