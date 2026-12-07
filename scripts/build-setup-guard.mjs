// deploy/setup-guard.js を app/dist/ssr/setup-guard.js に写し、マイグレーションのファイル名の一覧を埋め込む。
// Deploy ボタン経路（wrangler.jsonc の main）の入口になる。`npm run build` が vite build のあとに走らせる。
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const migrations = readdirSync(join(root, "app/db/migrations"))
  .filter((name) => name.endsWith(".sql"))
  .sort();
if (migrations.length === 0) {
  console.error("✗ app/db/migrations に SQL がありません");
  process.exit(1);
}
const source = readFileSync(join(root, "deploy/setup-guard.js"), "utf8");
const marker = "/* __MIGRATIONS__ */ []";
if (!source.includes(marker)) {
  console.error("✗ deploy/setup-guard.js に埋め込み位置がありません");
  process.exit(1);
}
writeFileSync(
  join(root, "app/dist/ssr/setup-guard.js"),
  source.replace(marker, JSON.stringify(migrations)),
);
console.log(`✓ setup-guard.js を書き出しました（マイグレーション ${migrations.length} 件）`);
