import type { ModuleManifest } from "../types";

const stripeKeyHelp = "Stripe の管理画面の「開発者 → API キー」。" +
  "テスト中は sk_test_ から始まるもの";
const webhookHelp = "Webhook の送信先に https://〈公開アドレス〉/stripe/webhook " +
  "を登録すると表示されます";

export const manifest: ModuleManifest = {
  id: "stripe",
  label: "カード決済（Stripe）",
  description: "申込のあと、Stripe の決済ページでお支払いいただきます" +
    "（カード情報はこのサービスを通りません）。",
  statusFlow: ["received", "awaiting_payment", "paid", "accepted"],
  inputs: [
    { key: "productName", label: "品名", type: "text", required: true },
    { key: "amountYen", label: "金額（円）", type: "number", required: true },
  ],
  env: [
    {
      key: "STRIPE_SECRET_KEY",
      help: stripeKeyHelp,
      secret: true,
      wizard: {
        label: "Stripe のシークレットキー",
        help: stripeKeyHelp,
        required: true,
      },
    },
    {
      key: "STRIPE_WEBHOOK_SECRET",
      help: webhookHelp,
      secret: true,
      wizard: {
        label: "Stripe の Webhook 署名シークレット",
        help: webhookHelp,
        required: false,
      },
    },
  ],
  seed: (inputs, quote) => [
    `INSERT INTO stripe_settings (campaign_id, product_name, amount_yen, currency) ` +
      `VALUES ('default', ${quote(inputs.productName)}, ${quote(Number(inputs.amountYen))}, 'jpy');`,
  ],
};
