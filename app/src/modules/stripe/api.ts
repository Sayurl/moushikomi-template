export interface CheckoutSessionInput {
  productName: string;
  amountYen: number;
  email: string;
  receiptCode: string;
  applicationId: number;
  origin: string;
}

export interface CheckoutSession {
  id: string;
  url: string | null;
}

type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export function checkoutSessionForm(input: CheckoutSessionInput): URLSearchParams {
  const fields: Record<string, string> = {
    mode: "payment",
    "line_items[0][price_data][currency]": "jpy",
    "line_items[0][price_data][unit_amount]": String(input.amountYen),
    "line_items[0][price_data][product_data][name]": input.productName,
    "line_items[0][quantity]": "1",
    customer_email: input.email,
    client_reference_id: input.receiptCode,
    "metadata[application_id]": String(input.applicationId),
    success_url: `${input.origin}/thanks?no=${encodeURIComponent(input.receiptCode)}&paid=1`,
    cancel_url: `${input.origin}/thanks?no=${encodeURIComponent(input.receiptCode)}&paid=0`,
  };
  return new URLSearchParams(fields);
}

export async function createCheckoutSession(
  secretKey: string,
  input: CheckoutSessionInput,
  fetcher: FetchLike = fetch,
): Promise<CheckoutSession> {
  const response = await fetcher("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secretKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: checkoutSessionForm(input).toString(),
  });
  if (!response.ok) throw new Error(`STRIPE_HTTP_${response.status}`);
  const result: unknown = await response.json();
  if (!isCheckoutSession(result)) throw new Error("STRIPE_INVALID_RESPONSE");
  return result;
}

function isCheckoutSession(value: unknown): value is CheckoutSession {
  return typeof value === "object" && value !== null &&
    "id" in value && typeof value.id === "string" &&
    "url" in value && (typeof value.url === "string" || value.url === null);
}
