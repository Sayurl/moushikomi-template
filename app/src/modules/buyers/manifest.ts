import type { ModuleManifest } from "../types";

export const manifest: ModuleManifest = {
  id: "buyers",
  label: "買い手アカウント",
  description: "買い手が申込履歴を確認できるアカウントを提供します。",
  inputs: [{
    key: "buyerMode",
    label: "申込方法",
    type: "select",
    options: [
      { value: "guest", label: "ゲスト可" },
      { value: "required", label: "会員必須" },
    ],
    required: true,
    defaultValue: "guest",
  }],
  env: [{
    key: "BUYER_PUBLIC_URL",
    help: "買い手認証メールのリンク先に使う店舗の公開 URL（例：https://example.workers.dev）",
    secret: false,
    wizard: {
      label: "店舗の公開 URL",
      help: "Host ヘッダーではなく、この URL をメールリンクに使います。",
      required: true,
    },
  }],
  seed: (inputs, quote) => [
    `INSERT INTO buyer_settings (campaign_id, mode) VALUES ('default', ${quote(inputs.buyerMode || "guest")});`,
  ],
};
