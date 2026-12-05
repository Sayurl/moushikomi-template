// 構成プログラム：プリセット（やりたいこと）とウィザードの入力から、アプリのコード構成を組み立てる。
//
// 「設定 = コード構成の組み立て」。wrangler 設定を書き換えるのではなく、
//   - どのモジュールを有効にするか（src/composition.generated.ts）
//   - どのテーブルを持つか（db/schema.ts → Void がマイグレーションを生成）
//   - 初期データ（モジュールの seed → 初回マイグレーションに追記）
//   - ワーカー名（void.config.ts）
// を組み立て、そのまま Void でデプロイできる状態の作業フォルダを作る。
//
// 使い方（開発用。正規の経路はセットアップウィザードがこれを呼ぶ）:
//   node tools/compose.mjs --in-place                 リポジトリの app/ を既定構成で組み直す（Deploy ボタン経路用）
//   node tools/compose.mjs --out instances/foo --preset event --worker foo --input campaignName=... --input capacity=30
import { spawn } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const TEMPLATE_APP = join(PACKAGE_ROOT, "app");
const VOID_CLI = join(PACKAGE_ROOT, "node_modules/void/dist/cli/cli.mjs");
const DEFAULT_WORKER_NAME = "moushikomi-template";
const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const DATETIME_UTC = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;

/** テンプレートの app/ からワークスペースへ写すもの（ワークスペース固有の状態は写さない） */
const COPY_ENTRIES = ["pages", "src", "public", "routes", "middleware", "auth.ts", "vite.config.ts", "tsconfig.json"];

export function checkNodeVersion() {
  const [major, minor] = process.versions.node.split(".").map(Number);
  if (!((major === 24 && minor >= 22) || (major === 26 && minor >= 12) || major > 26)) {
    throw new Error(`Node.js 24.22 以上が必要です（現在 ${process.versions.node}）`);
  }
}

export async function loadCatalog(appDir = TEMPLATE_APP) {
  const { presets, DEFAULT_PRESET_ID } = await import(pathToFileURL(join(appDir, "src/presets.ts")).href);
  const modulesDir = join(appDir, "src/modules");
  const manifests = [];
  for (const entry of readdirSync(modulesDir, { withFileTypes: true })) {
    const file = join(modulesDir, entry.name, "manifest.ts");
    if (entry.isDirectory() && existsSync(file)) {
      manifests.push((await import(pathToFileURL(file).href)).manifest);
    }
  }
  manifests.sort((a, b) => (a.required === b.required ? a.id.localeCompare(b.id) : a.required ? -1 : 1));
  return { presets, defaultPresetId: DEFAULT_PRESET_ID, manifests };
}

/** プリセットから有効にするモジュールを解決する（背骨＋プリセット＋依存） */
export function resolveModules(catalog, presetId, extraModules = []) {
  const preset = catalog.presets.find((p) => p.id === presetId);
  if (!preset) throw new Error(`プリセット ${presetId} がありません`);
  const byId = new Map(catalog.manifests.map((m) => [m.id, m]));
  const enabled = new Set(catalog.manifests.filter((m) => m.required).map((m) => m.id));
  const visit = (id) => {
    const m = byId.get(id);
    if (!m) throw new Error(`モジュール ${id} がありません`);
    if (enabled.has(id) && !m.required) return;
    enabled.add(id);
    for (const dep of m.dependsOn ?? []) visit(dep);
  };
  for (const id of [...preset.modules, ...extraModules]) visit(id);
  return catalog.manifests.filter((m) => enabled.has(m.id));
}

/** ウィザードの入力を検証し、既定値を補う。エラーは { key: 文言 } で返す */
export function validateInputs(manifests, raw, { useDefaults = false } = {}) {
  const values = {};
  const errors = {};
  for (const m of manifests) {
    for (const input of m.inputs) {
      let v = String(raw[input.key] ?? "").trim();
      if (!v && useDefaults && input.defaultValue !== undefined) v = input.defaultValue;
      if (!v) {
        if (input.required) errors[input.key] = `${input.label}を入力してください`;
        values[input.key] = "";
        continue;
      }
      if (input.type === "text" && v.length > 200) errors[input.key] = `${input.label}は200文字以内で入力してください`;
      if (input.type === "email" && (v.length > 254 || !/^[^\s@<>()"',;]+@[^\s@<>()"',;]+\.[^\s@<>()"',;]+$/.test(v))) {
        errors[input.key] = `${input.label}の形式が正しくありません`;
      }
      if (input.type === "select" && !(input.options ?? []).some((o) => o.value === v)) {
        errors[input.key] = `${input.label}の選択が正しくありません`;
      }
      if (input.type === "number" && !/^[1-9]\d{0,6}$/.test(v)) errors[input.key] = `${input.label}は1以上の整数で入力してください`;
      if (input.type === "datetime" && !DATETIME_UTC.test(v)) errors[input.key] = `${input.label}の形式が正しくありません`;
      values[input.key] = v;
    }
  }
  for (const m of manifests) {
    for (const key of m.requiresInputs ?? []) {
      if (!String(values[key] ?? "").trim()) {
        errors[key] = key === "priceYen"
          ? "代金（円）を入力してください（カード決済／銀行振込に必要です）"
          : `${key}を入力してください`;
      }
    }
    for (const conflict of m.conflictsWith ?? []) {
      if (manifests.some((enabled) => enabled.id === conflict)) {
        const pair = [m.id, conflict].sort().join(":");
        errors[`conflict:${pair}`] = pair === "bank-transfer:stripe"
          ? "カード決済と銀行振込は、今は同時に使えません"
          : `${m.label}と${conflict}は同時に使えません`;
      }
    }
  }
  return { values, errors };
}

/** SQL リテラル。seed はこれだけを通して値を埋め込む */
export function quote(value) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("数値が不正です");
    return String(value);
  }
  return `'${String(value).replaceAll("'", "''")}'`;
}

function voidConfigSource(workerName, extra = {}) {
  return `// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。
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
    name: ${JSON.stringify(workerName)},
    // 公開アドレス（workers.dev）と版ごとのプレビュー URL を明示する。書いていないと、2回目以降の
    // void deploy が「ダッシュボードで管理された設定」とみなして止まる（新しい Worker の既定値に合わせる）
    workers_dev: true,
    preview_urls: true,
    // 独自ドメインのルートは使わない（明示しないと、前の版から引き継ごうとして止まることがある）
    routes: [],
  },${Object.entries(extra)
    .map(([k, v]) => `\n  ${JSON.stringify(k)}: ${JSON.stringify(v, null, 2).replaceAll("\n", "\n  ")},`)
    .join("")}
});
`;
}

function compositionSource(presetId, manifests) {
  const ident = (id) => id.replace(/[^a-zA-Z0-9]/g, "_") + "Module";
  return `// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。
${manifests.map((m) => `import ${ident(m.id)} from "./modules/${m.id}";`).join("\n")}
import type { ServerModule } from "./modules/server-types";

export const PRESET_ID = ${JSON.stringify(presetId)};
export const modules: ServerModule[] = [${manifests.map((m) => ident(m.id)).join(", ")}];
`;
}

function clientCompositionSource(appDir, manifests) {
  const withClient = manifests.filter((m) => existsSync(join(appDir, "src/modules", m.id, "client.tsx")));
  const ident = (id) => id.replace(/[^a-zA-Z0-9]/g, "_") + "Client";
  return `// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。
export const enabledModuleIds: readonly string[] = ${JSON.stringify(manifests.map((m) => m.id))};
${withClient.map((m) => `import ${ident(m.id)} from "./modules/${m.id}/client";`).join("\n")}
import type { ClientModule } from "./modules/client-types";

export const clientModules: ClientModule[] = [${withClient.map((m) => ident(m.id)).join(", ")}];
`;
}

function cronSource(manifest) {
  if (manifest.cron === "reminder") {
    return `// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。\nimport handler from "../src/modules/reminder/cron";\n\nexport const cron = "0 0 * * *";\nexport default handler;\n`;
  }
  throw new Error(`定期実行ジョブの生成方法がありません：${manifest.id}`);
}

function writeCronSources(appDir, manifests) {
  const cronManifests = manifests.filter((m) => m.cron);
  const dir = join(appDir, "crons");
  rmSync(dir, { recursive: true, force: true });
  if (cronManifests.length === 0) return;
  mkdirSync(dir, { recursive: true });
  for (const manifest of cronManifests) {
    writeFileSync(join(dir, `${manifest.cron}.ts`), cronSource(manifest));
  }
}

function envSource(manifests) {
  const entries = manifests.flatMap((m) => (m.env ?? []).map((e) => ({ ...e, module: m.id })));
  return `// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。
// 有効なモジュールが使う環境変数。値が無いときの振る舞いは各モジュールが決めるので、すべて optional。
// ローカルでは app/.env、本番では \`void secret put <名前>\`（ウィザードが代行する）で値を入れる。
import { defineEnv, string } from "void/env";

export default defineEnv({
${entries.map((e) => `  // [${e.module}] ${e.help}\n  ${e.key}: string().optional(),`).join("\n")}
});
`;
}

function schemaSource(appDir, manifests) {
  // テーブルを持たないモジュール（schema.ts が無い）は飛ばす
  const withSchema = manifests.filter((m) => existsSync(join(appDir, "src/modules", m.id, "schema.ts")));
  return `// このファイルは構成プログラム（tools/compose.mjs）が生成する。手で編集しない。
// 有効なモジュールのテーブルだけを再エクスポートし、マイグレーションはここから生成される。
${withSchema.map((m) => `export * from "../src/modules/${m.id}/schema";`).join("\n")}
`;
}

function runVoid(appDir, args, log) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, [VOID_CLI, ...args], { cwd: appDir, env: { ...process.env, CI: "1" } });
    let output = "";
    const onData = (chunk) => {
      output += chunk;
      log(String(chunk));
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolvePromise(output);
      else reject(new Error(`void ${args.join(" ")} が失敗しました（終了コード ${code}）`));
    });
  });
}

function listMigrations(appDir) {
  const dir = join(appDir, "db/migrations");
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith(".sql")).sort() : [];
}

/**
 * 構成を組み立てる。
 * @param {object} o
 * @param {string} [o.outDir]     ワークスペース（省略時は inPlace）
 * @param {boolean} [o.inPlace]   リポジトリの app/ をそのまま組み直す（Deploy ボタン経路の既定構成）
 * @param {string} o.presetId
 * @param {Record<string,string>} o.inputs
 * @param {string} [o.workerName]
 * @param {(line: string) => void} [o.log]
 */
export async function compose({
  outDir,
  inPlace = false,
  presetId,
  extraModules = [],
  inputs,
  workerName = DEFAULT_WORKER_NAME,
  log = (s) => process.stdout.write(s),
}) {
  checkNodeVersion();
  if (!WORKER_NAME.test(workerName)) throw new Error("公開名は英小文字・数字・ハイフンで、63文字以内にしてください");
  const catalog = await loadCatalog();
  const manifests = resolveModules(catalog, presetId, extraModules);
  const { values, errors } = validateInputs(manifests, inputs, { useDefaults: inPlace });
  // プリセットが決める値（利用者の入力ではない）。core の seed が使う
  const preset = catalog.presets.find((p) => p.id === presetId);
  const flow = preset?.statusFlow ?? manifests.find((m) => m.statusFlow)?.statusFlow;
  if (flow) values.statusFlow = JSON.stringify(flow);
  if (preset?.formFields) values.formFields = JSON.stringify(preset.formFields);
  if (Object.keys(errors).length > 0) {
    const e = new Error("入力に誤りがあります");
    e.fieldErrors = errors;
    throw e;
  }

  const workspace = inPlace ? PACKAGE_ROOT : resolve(outDir);
  const appDir = inPlace ? TEMPLATE_APP : join(workspace, "app");
  const instanceFile = join(workspace, inPlace ? "app/instance.json" : "instance.json");
  const previous = existsSync(instanceFile) ? JSON.parse(readFileSync(instanceFile, "utf8")) : null;
  const deployed = !inPlace && existsSync(join(appDir, "void.lock.json"));
  const fresh = !deployed;
  if (deployed) {
    // 公開済みの店舗から機能を外すと、そのテーブル（＝申込や設定のデータ）を消すマイグレーションになる。
    // 取り返しがつかないので、構成プログラムでは受け付けない
    const removed = (previous?.modules ?? []).filter((id) => !manifests.some((m) => m.id === id));
    if (removed.length > 0) {
      throw new Error(`公開済みの申込フォームから機能を外すことはできません（データが消えるため）：${removed.join(", ")}`);
    }
  }

  // 1. コードを写す（ワークスペース固有の状態 = db/migrations, void.lock.json, .void は残す）
  if (!inPlace) {
    mkdirSync(appDir, { recursive: true });
    for (const entry of COPY_ENTRIES) {
      const from = join(TEMPLATE_APP, entry);
      if (!existsSync(from)) continue;
      rmSync(join(appDir, entry), { recursive: true, force: true });
      cpSync(from, join(appDir, entry), { recursive: true });
    }
    // パッケージの外にあるワークスペースからも、同梱の依存（void、vite など）が見つかるようにする。
    // Node は親フォルダをさかのぼって node_modules を探すので、パッケージの中にあれば不要
    const rel = relative(PACKAGE_ROOT, workspace);
    const outside = rel.startsWith("..") || resolve(rel) === rel;
    const link = join(workspace, "node_modules");
    if (outside && !existsSync(link)) symlinkSync(join(PACKAGE_ROOT, "node_modules"), link, "dir");
    // 同じ理由で、ESM の扱い（type: module）と依存の宣言（Void がフレームワークの判定に使う）もパッケージと揃える
    if (outside) {
      const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, "package.json"), "utf8"));
      const wsPkg = {
        private: true,
        type: pkg.type,
        dependencies: pkg.dependencies,
        devDependencies: pkg.devDependencies,
      };
      writeFileSync(join(workspace, "package.json"), `${JSON.stringify(wsPkg, null, 2)}\n`);
    }
    log(`✓ アプリのコードを用意しました（${appDir}）\n`);
  }

  // 2. 構成を書く
  mkdirSync(join(appDir, "db"), { recursive: true });
  writeCronSources(appDir, manifests);
  writeFileSync(join(appDir, "src/composition.generated.ts"), compositionSource(presetId, manifests));
  writeFileSync(join(appDir, "src/composition.client.generated.ts"), clientCompositionSource(appDir, manifests));
  writeFileSync(join(appDir, "env.ts"), envSource(manifests));
  writeFileSync(join(appDir, "db/schema.ts"), schemaSource(appDir, manifests), { flag: "w" });
  const extraConfig = {};
  for (const m of manifests) Object.assign(extraConfig, m.voidConfig?.(values) ?? {});
  writeFileSync(join(appDir, "void.config.ts"), voidConfigSource(workerName, extraConfig));
  log(`✓ 構成を組み立てました：${manifests.map((m) => m.label).join("、")}\n`);

  // 3. マイグレーション。デプロイ済み（void.lock.json がある）なら履歴は書き換えず、差分だけを足す。
  //    まだデプロイしていなければ、入力の変更も含めて最初から組み直す
  if (fresh) {
    rmSync(join(appDir, "db/migrations"), { recursive: true, force: true });
    // 未公開のワークスペースは履歴を作り直すので、試験用のローカル DB も作り直す（旧い履歴と食い違うため）。
    // リポジトリの app/（--in-place）の開発用 DB には触らない
    if (!inPlace) rmSync(join(appDir, ".void/v3/d1"), { recursive: true, force: true });
  }
  const before = new Set(listMigrations(appDir));
  // マイグレーションはファイル名の時刻（UTC・秒単位）順に適用される。直前のものと同じ秒に作ると、
  // 名前の後半（ランダムな語）で順序が決まって逆転しうるので、次の秒まで待つ
  const latest = [...before].pop()?.slice(0, 14);
  const utcStamp = () => new Date().toISOString().replace(/\D/g, "").slice(0, 14);
  while (latest && utcStamp() <= latest) await new Promise((r) => setTimeout(r, 200));
  await runVoid(appDir, ["db", "generate"], () => {});
  const created = listMigrations(appDir).filter((f) => !before.has(f));

  const newlyEnabled = manifests.filter((m) => !previous?.modules?.includes(m.id) || fresh);
  const seedSql = newlyEnabled.flatMap((m) => m.seed?.(values, quote) ?? []);
  if (seedSql.length > 0) {
    if (created.length !== 1) throw new Error("初期データを入れるマイグレーションを特定できませんでした");
    const file = join(appDir, "db/migrations", created[0]);
    const body = readFileSync(file, "utf8").trimEnd();
    writeFileSync(
      file,
      `${body}\n--> statement-breakpoint\n-- 初期データ（構成プログラムが追記）\n${seedSql.join("\n--> statement-breakpoint\n")}\n`,
    );
  }
  log(created.length > 0 ? `✓ データベースの変更を用意しました（${created.join(", ")}）\n` : "✓ データベースの変更はありません\n");

  // Void の secret コマンドなどが、デプロイ先を Cloudflare（利用者自身のアカウント）として扱うようにする
  if (!inPlace) {
    mkdirSync(join(appDir, ".void"), { recursive: true });
    const projectFile = join(appDir, ".void/project.json");
    const project = existsSync(projectFile) ? JSON.parse(readFileSync(projectFile, "utf8")) : {};
    writeFileSync(projectFile, `${JSON.stringify({ ...project, platform: "cloudflare" }, null, 2)}\n`);
  }

  // 4. 記録（次に組み直すときの差分の基準）
  // 公開の記録（deployedUrl、合鍵の発行済みなど）は引き継ぐ
  const instance = {
    ...(previous ?? {}), presetId, extraModules, modules: manifests.map((m) => m.id), inputs: values, workerName,
  };
  writeFileSync(instanceFile, `${JSON.stringify(instance, null, 2)}\n`);
  return { appDir, workspace, instance, migrations: created };
}

// CLI
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const opts = { inputs: {} };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--in-place") opts.inPlace = true;
    else if (a === "--out") opts.outDir = args[++i];
    else if (a === "--preset") opts.presetId = args[++i];
    else if (a === "--module") (opts.extraModules ??= []).push(args[++i]);
    else if (a === "--worker") opts.workerName = args[++i];
    else if (a === "--input") {
      const [k, ...v] = args[++i].split("=");
      opts.inputs[k] = v.join("=");
    } else throw new Error(`不明な引数: ${a}`);
  }
  if (!opts.presetId) opts.presetId = (await loadCatalog()).defaultPresetId;
  if (!opts.inPlace && !opts.outDir) throw new Error("--in-place か --out を指定してください");
  compose(opts).catch((e) => {
    console.error(`✗ ${e.message}`);
    if (e.fieldErrors) console.error(e.fieldErrors);
    process.exit(1);
  });
}
