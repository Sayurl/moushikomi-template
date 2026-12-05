import type { ModuleManifest } from "../types";

/** 背骨：受付 → 保存 → 一覧。常に有効 */
export const manifest: ModuleManifest = {
  id: "core",
  label: "申込の受付と一覧",
  description: "フォームで申込を受け付け、管理画面で一覧できます。",
  required: true,
  inputs: [
    {
      key: "campaignName",
      label: "受付の名前",
      type: "text",
      required: true,
      help: "フォームの見出しになります（例：12月の収穫体験 申込）",
      defaultValue: "申込受付",
    },
  ],
  seed: (inputs, quote) => [
    `INSERT INTO campaigns (id, name, status) VALUES ('default', ${quote(inputs.campaignName)}, 'open');`,
  ],
};
