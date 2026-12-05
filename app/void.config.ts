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
  },
});
