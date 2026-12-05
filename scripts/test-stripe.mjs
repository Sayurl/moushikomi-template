import assert from "node:assert/strict";
import { createCheckoutSession } from "../app/src/modules/stripe/api.ts";
import { verifyStripeSignature } from "../app/src/modules/stripe/webhook.ts";

const captured = [];
const fakeFetch = async (url, init) => {
  captured.push({ url, init });
  return Response.json({ id: "cs_test_123", url: "https://checkout.stripe.test/session" });
};
const session = await createCheckoutSession("sk_test_dummy", {
  productName: "申込参加費",
  amountYen: 2500,
  email: "buyer@example.com",
  receiptCode: "K7Q2-M9XD",
  applicationId: 42,
  origin: "https://shop.example.com",
}, fakeFetch);
assert.deepEqual(session, { id: "cs_test_123", url: "https://checkout.stripe.test/session" });
assert.equal(captured.length, 1);
assert.equal(captured[0].url, "https://api.stripe.com/v1/checkout/sessions");
assert.equal(captured[0].init.method, "POST");
assert.equal(captured[0].init.headers.Authorization, "Bearer sk_test_dummy");
assert.equal(captured[0].init.headers["Content-Type"], "application/x-www-form-urlencoded");
const form = new URLSearchParams(captured[0].init.body);
assert.equal(form.get("mode"), "payment");
assert.equal(form.get("line_items[0][price_data][currency]"), "jpy");
assert.equal(form.get("line_items[0][price_data][unit_amount]"), "2500");
assert.equal(form.get("line_items[0][price_data][product_data][name]"), "申込参加費");
assert.equal(form.get("line_items[0][quantity]"), "1");
assert.equal(form.get("customer_email"), "buyer@example.com");
assert.equal(form.get("client_reference_id"), "K7Q2-M9XD");
assert.equal(form.get("metadata[application_id]"), "42");
assert.equal(form.get("success_url"), "https://shop.example.com/thanks?no=K7Q2-M9XD&paid=1");
assert.equal(form.get("cancel_url"), "https://shop.example.com/thanks?no=K7Q2-M9XD&paid=0");

const secret = "whsec_test";
const now = 1_800_000_000;
const payload = JSON.stringify({ id: "evt_test", type: "checkout.session.completed" });
const key = await crypto.subtle.importKey(
  "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
);
const digest = new Uint8Array(await crypto.subtle.sign(
  "HMAC", key, new TextEncoder().encode(`${now}.${payload}`),
));
const signature = [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const header = `t=${now},v1=${signature}`;
assert.equal(await verifyStripeSignature(payload, header, secret, now), true);
assert.equal(await verifyStripeSignature(payload, header, secret, now + 301), false);
assert.equal(await verifyStripeSignature(`${payload} `, header, secret, now), false);
assert.equal(await verifyStripeSignature(payload, header, "whsec_other", now), false);
assert.equal(await verifyStripeSignature(payload, `t=${now},v1=${"0".repeat(64)},v1=${signature}`, secret, now), true);

console.log("stripe checks passed");
