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
  seed: (inputs, quote) => [
    `INSERT INTO buyer_settings (campaign_id, mode) VALUES ('default', ${quote(inputs.buyerMode || "guest")});`,
  ],
};
