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
    { key: "priceYen", label: "代金（円）", type: "number", required: false,
      help: "お支払いが要る申込のときだけ。税込み" },
  ],
  env: [
    { key: "ADMIN_KEY", help: "管理画面の合鍵（Cloudflare Access を使わない場合）。32文字以上のランダムな文字列", secret: true },
    { key: "ACCESS_TEAM_DOMAIN", help: "Cloudflare Access のチームドメイン（例：myteam.cloudflareaccess.com）", secret: false },
    { key: "ACCESS_AUD", help: "Cloudflare Access アプリケーションの AUD タグ", secret: false },
  ],
  seed: (inputs, quote) => [
    // statusFlow は利用者の入力ではなく、構成プログラムがプリセットから入れる
    `INSERT INTO campaigns (id, name, status, status_flow, price_yen) `
      + `VALUES ('default', ${quote(inputs.campaignName)}, 'open', ${quote(inputs.statusFlow || null)}, `
      + `${inputs.priceYen ? quote(Number(inputs.priceYen)) : "NULL"});`,
    ...(inputs.formFields ? [
      `INSERT INTO form_revisions (campaign_id, status, fields, content_hash, published_at) `
        + `VALUES ('default', 'published', ${quote(inputs.formFields)}, 'preset', datetime('now'));`,
    ] : []),
  ],
};
