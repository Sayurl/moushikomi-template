// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。
import { defineConfig } from "void/config";

export default defineConfig({
  routing: {
    typedRoutes: true,
  },
  head: {
    titleTemplate: "%s",
    htmlAttrs: { lang: "ja" },
    meta: [
      { charset: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
    ],
  },
  worker: {
    compatibility_date: "2026-03-24",
  },
  cloudflare: {
    name: "moushikomi-template",
    // 公開アドレス（workers.dev）と版ごとのプレビュー URL を明示する。書いていないと、2回目以降の
    // void deploy が「ダッシュボードで管理された設定」とみなして止まる（新しい Worker の既定値に合わせる）
    workers_dev: true,
    preview_urls: true,
    // 独自ドメインのルートは使わない（明示しないと、前の版から引き継ごうとして止まることがある）
    routes: [],
  },
});
