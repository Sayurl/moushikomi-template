import type { ModuleManifest } from "../types";

export const manifest: ModuleManifest = {
  id: "turnstile",
  label: "ボット対策",
  description: "機械による大量の申込を防ぎます（Cloudflare Turnstile）。",
  inputs: [],
  env: [
    {
      key: "TURNSTILE_SITE_KEY",
      secret: false,
      help: "Turnstile のサイトキー",
      wizard: {
        label: "ボット対策のサイトキー",
        help: "Cloudflare の管理画面の「Turnstile」で、この申込フォームのアドレスを追加すると表示されます",
        required: true,
      },
    },
    {
      key: "TURNSTILE_SECRET_KEY",
      secret: true,
      help: "Turnstile のシークレットキー",
      wizard: {
        label: "ボット対策のシークレットキー",
        help: "サイトキーと同じ画面に表示されます。他の人に見せないでください",
        required: true,
      },
    },
  ],
};
