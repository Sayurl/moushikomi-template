// Deploy ボタン経路の「設定が済んでいない」3状態を、ローカルの wrangler dev（本番と同じビルド・wrangler.jsonc）で確かめる。
//
//   1. BETTER_AUTH_SECRET 無し            → 公開側は 503「準備中」、管理画面は開かない
//   2. 秘密値あり・マイグレーション無し     → 公開側は 503「準備中」、管理画面は 403
//   3. 秘密値あり・マイグレーション済み・ADMIN_KEY 無し → 公開フォーム 200、管理画面は 403
//
// どの状態でも、案内の画面に秘密値の名前や「表が無い」などの原因が出ないことを確かめる。
// 秘密値はこのテストが作るその場限りの値（--var）。Cloudflare には何も書き込まない（--local）。
//
// 使い方: npm run build && node scripts/test-setup-guard.mjs
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// wrangler dev はビルドの出力（wrangler.jsonc の main）を起動する。ビルド前（CI の Tests の段など）は飛ばす。
// CI ではビルドのあとの段でこのテストを走らせる（.github/workflows/ci.yml）
if (!existsSync(join(root, "app/dist/ssr/setup-guard.js"))) {
  console.log("skip: ビルドの出力が無いので setup guard のテストを飛ばします（npm run build のあとに実行する）");
  process.exit(0);
}
const persist = mkdtempSync(join(tmpdir(), "setup-guard-"));
// 状態ごとに別のポートを使う。前の状態の wrangler dev が止まりきる前に、次の状態のテストが前のサーバーへ
// つながると、前の状態の応答を見てしまう（CI で起きた）
let port = 8790 + Math.floor(Math.random() * 100);
let base = "";
const testSecret = randomBytes(32).toString("hex");
const LEAKS = ["BETTER_AUTH_SECRET", "ADMIN_KEY", "secret", "migration", "d1_migrations", "no such table", "秘密値", "表が"];

async function withServer(vars, fn) {
  port += 1;
  base = `http://127.0.0.1:${port}`;
  const args = ["wrangler", "dev", "--local", "--port", String(port), "--ip", "127.0.0.1",
    "--persist-to", persist, "--show-interactive-dev-session=false"];
  for (const [k, v] of Object.entries(vars)) args.push("--var", `${k}:${v}`);
  // detached でプロセスグループを分け、後始末でグループごと止める（npx だけを止めると wrangler・workerd が残る）
  const child = spawn("npx", args, { cwd: root, stdio: ["ignore", "pipe", "pipe"], detached: true });
  let log = "";
  child.stdout.on("data", (d) => { log += d; });
  child.stderr.on("data", (d) => { log += d; });
  try {
    for (let i = 0; ; i++) {
      try { await fetch(`${base}/__health-probe`); break; } catch {
        if (child.exitCode !== null) throw new Error(`wrangler dev が終了した（${child.exitCode}）:\n${log}`);
        if (i > 120) throw new Error(`wrangler dev が起動しない:\n${log}`);
        await new Promise((r) => setTimeout(r, 500));
      }
    }
    await fn(() => log);
  } finally {
    // すでに終了している子プロセスでは exit がもう来ないので、待たない（待つと top-level await が解決せず exit 13 になる）
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((r) => child.once("exit", r));
      try { process.kill(-child.pid, "SIGTERM"); } catch { child.kill("SIGTERM"); }
      await exited;
    } else {
      try { process.kill(-child.pid, "SIGTERM"); } catch { /* すでに止まっている */ }
    }
  }
}

async function get(path, init) {
  const res = await fetch(base + path, { redirect: "manual", ...init });
  return { status: res.status, body: await res.text(), headers: res.headers };
}

function assertSetupPage(r, label) {
  assert.equal(r.status, 503, `${label}: 503 のはず（実際 ${r.status}）`);
  assert.match(r.body, /準備中です/, `${label}: 案内の文言`);
  assert.equal(r.headers.get("cache-control"), "no-store", `${label}: no-store`);
  for (const word of LEAKS) assert.ok(!r.body.includes(word), `${label}: 案内に「${word}」が出ている`);
}

function assertNoLeakInLog(log, label) {
  // 案内を返した公開側のリクエストについて、原因を書くログを足していないこと（Void 自身のログは対象外の経路だけで出る）
  assert.ok(!/setup-guard|準備中/.test(log), `${label}: ガードがログに何か書いている`);
}

const results = [];
try {
  // 1. 秘密値なし
  await withServer({}, async (log) => {
    for (const path of ["/", "/c/default", "/c/unknown"]) assertSetupPage(await get(path), `1 ${path}`);
    const head = await fetch(`${base}/`, { method: "HEAD" });
    assert.equal(head.status, 503, "1 HEAD /");
    const admin = await get("/admin");
    assert.notEqual(admin.status, 200, "1 /admin が開いてはいけない");
    assert.ok(!/準備中です/.test(admin.body), "1 /admin に公開側の案内を出さない（管理画面の挙動は変えない）");
    const keyed = await get("/admin?key=" + "x".repeat(40));
    assert.ok(keyed.status !== 200 && keyed.status !== 303, "1 /admin?key= で開いてはいけない");
    assertNoLeakInLog(log(), "1");
    results.push(`1 秘密値なし: / と /c/* は 503 の案内、/admin は ${admin.status}`);
  });

  // 2. 秘密値あり・マイグレーションなし
  await withServer({ BETTER_AUTH_SECRET: testSecret }, async (log) => {
    for (const path of ["/", "/c/default"]) assertSetupPage(await get(path), `2 ${path}`);
    const admin = await get("/admin");
    assert.equal(admin.status, 403, `2 /admin は 403 のはず（実際 ${admin.status}）`);
    assertNoLeakInLog(log(), "2");
    results.push(`2 秘密値あり・表なし: / と /c/* は 503 の案内、/admin は 403`);
  });

  // 3. マイグレーションを当てる（ローカルのみ）→ 秘密値あり・ADMIN_KEY なし
  const migrate = spawnSync("npx", ["wrangler", "d1", "migrations", "apply", "DB", "--local", "--persist-to", persist],
    { cwd: root, encoding: "utf8", env: { ...process.env, CI: "1" } });
  assert.equal(migrate.status, 0, `マイグレーションの適用に失敗:\n${migrate.stdout}\n${migrate.stderr}`);
  await withServer({ BETTER_AUTH_SECRET: testSecret }, async () => {
    const top = await get("/");
    assert.equal(top.status, 200, `3 / は 200 のはず（実際 ${top.status}）`);
    assert.ok(!/準備中です/.test(top.body), "3 / に案内が出てはいけない");
    const form = await get("/c/default");
    assert.equal(form.status, 200, `3 /c/default は 200 のはず（実際 ${form.status}）`);
    const unknown = await get("/c/no-such-campaign");
    assert.equal(unknown.status, 404, `3 未知のキャンペーンは 404 のまま（実際 ${unknown.status}）`);
    const admin = await get("/admin");
    assert.equal(admin.status, 403, `3 /admin は 403 のはず（実際 ${admin.status}）`);
    const keyed = await get("/admin?key=" + "x".repeat(40));
    assert.equal(keyed.status, 403, `3 /admin?key= は 403 のはず（実際 ${keyed.status}）`);
    results.push("3 秘密値と表あり・ADMIN_KEY なし: / と /c/default は 200、未知の id は 404、/admin は 403");
  });
  for (const line of results) console.log(`✓ ${line}`);
  console.log("setup guard checks passed");
} finally {
  rmSync(persist, { recursive: true, force: true });
}
