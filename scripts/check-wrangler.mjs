// パッケージのデプロイ設定（wrangler.jsonc）が、Void のビルド結果が必要とするものを満たしているか検査する。
//
// Void はコードの import からバインディングを推論し、ビルド時に app/dist/ssr/wrangler.json を書き出す。
// パッケージはその生成物ではなく、コミット済みの wrangler.jsonc でデプロイする（Deploy ボタンが読むのがこちら）。
// 両者がずれると「ビルドは通るが本番でバインディングが無い」形で静かに壊れるので、ビルドの最後で止める。
//
// 使い方: node scripts/check-wrangler.mjs   （npm run build の最後に走る）
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

/** JSONC のコメントと末尾カンマを、文字列の中身を壊さずに取り除く */
function parseJsonc(text) {
  let out = "";
  let inString = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inString) {
      out += ch;
      if (ch === "\\") out += text[++i] ?? "";
      else if (ch === '"') inString = false;
    } else if (ch === '"') {
      inString = true;
      out += ch;
    } else if (ch === "/" && next === "/") {
      while (i < text.length && text[i] !== "\n") i++;
      out += "\n";
    } else if (ch === "/" && next === "*") {
      i += 2;
      while (i < text.length && !(text[i] === "*" && text[i + 1] === "/")) i++;
      i++;
    } else {
      out += ch;
    }
  }
  return JSON.parse(out.replace(/,(\s*[}\]])/g, "$1"));
}

const pkg = parseJsonc(readFileSync(join(root, "wrangler.jsonc"), "utf8"));
const built = JSON.parse(readFileSync(join(root, "app/dist/ssr/wrangler.json"), "utf8"));

const problems = [];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

for (const key of ["compatibility_date", "no_bundle", "rules"]) {
  if (!same(pkg[key], built[key])) problems.push(`${key}: wrangler.jsonc=${JSON.stringify(pkg[key])} / Void=${JSON.stringify(built[key])}`);
}
const flags = (c) => [...(c.compatibility_flags ?? [])].sort();
if (!same(flags(pkg), flags(built))) problems.push(`compatibility_flags: wrangler.jsonc=${JSON.stringify(flags(pkg))} / Void=${JSON.stringify(flags(built))}`);

// 入口は Void の出力を包む setup-guard.js（scripts/build-setup-guard.mjs が同じフォルダに書き出す）
const builtDir = "app/dist/ssr";
if (pkg.main !== `${builtDir}/setup-guard.js`) problems.push(`main: wrangler.jsonc=${pkg.main} が ${builtDir}/setup-guard.js を指していない`);
else {
  const guard = readFileSync(join(root, pkg.main), "utf8");
  if (!guard.includes(`from "./${built.main}"`)) problems.push(`main: setup-guard.js が Void の出力 ${built.main} を包んでいない`);
}

for (const key of ["binding", "not_found_handling"]) {
  if (pkg.assets?.[key] !== built.assets?.[key]) problems.push(`assets.${key}: wrangler.jsonc=${pkg.assets?.[key]} / Void=${built.assets?.[key]}`);
}

// バインディング: Void の出力にあるものは、すべて wrangler.jsonc にも宣言されていること
const BINDING_ARRAYS = [
  "d1_databases",
  "kv_namespaces",
  "r2_buckets",
  "services",
  "analytics_engine_datasets",
  "hyperdrive",
  "vectorize",
  "workflows",
  "send_email",
];
for (const key of BINDING_ARRAYS) {
  const declared = new Set((pkg[key] ?? []).map((b) => b.binding));
  for (const b of built[key] ?? []) {
    if (!declared.has(b.binding)) problems.push(`${key}: Void が ${b.binding} を使うが wrangler.jsonc に宣言が無い`);
  }
}
const declaredProducers = new Set((pkg.queues?.producers ?? []).map((q) => q.binding));
for (const q of built.queues?.producers ?? []) {
  if (!declaredProducers.has(q.binding)) problems.push(`queues.producers: Void が ${q.binding} を使うが wrangler.jsonc に宣言が無い`);
}
const declaredDo = new Set((pkg.durable_objects?.bindings ?? []).map((d) => d.name));
for (const d of built.durable_objects?.bindings ?? []) {
  if (!declaredDo.has(d.name)) problems.push(`durable_objects: Void が ${d.name} を使うが wrangler.jsonc に宣言が無い`);
}
for (const key of ["ai", "browser", "version_metadata"]) {
  if (built[key] && !pkg[key]) problems.push(`${key}: Void が使うが wrangler.jsonc に宣言が無い`);
}
for (const key of ["migrations", "triggers", "vars"]) {
  if (built[key] && !same(built[key], pkg[key])) problems.push(`${key}: Void の出力と wrangler.jsonc が一致しない（手で揃える）`);
}

if (problems.length > 0) {
  console.error("✗ wrangler.jsonc が Void のビルド結果と食い違っています:");
  for (const p of problems) console.error(`  - ${p}`);
  console.error("  wrangler.jsonc（パッケージのデプロイ設定の正）を直してから、もう一度ビルドしてください。");
  process.exit(1);
}
console.log("✓ wrangler.jsonc はビルド結果と一致しています");
