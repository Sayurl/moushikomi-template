// セットアップウィザード（ローカルで動く GUI）。
//
// 利用者はこの画面だけを操作する。裏で構成プログラム（tools/compose.mjs）と Void の CLI を自動実行する。
// 将来はインストーラー（.exe / .dmg）がこのサーバーを起動してブラウザを開く。開発中は `npm run wizard`。
//
// 安全のための約束:
// - 127.0.0.1 でだけ待ち受ける
// - Host ヘッダーを検査する（DNS リバインディング対策）
// - 変更を伴う API は、起動ごとに作るトークンをヘッダーで要求する（他サイトからの操作を防ぐ）
// - Cloudflare の認証情報はこのサーバーを通らない（Void の CLI がブラウザでログインし、自分で保持する）
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGE_ROOT, checkNodeVersion, compose, loadCatalog, resolveModules } from "../tools/compose.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const VOID_CLI = join(PACKAGE_ROOT, "node_modules/void/dist/cli/cli.mjs");
/** 子プロセス（void の CLI と、その中で走る vite）が同梱のツールを見つけられるようにする */
const CHILD_ENV = {
  ...process.env,
  PATH: [join(PACKAGE_ROOT, "node_modules/.bin"), dirname(process.execPath), process.env.PATH].join(":"),
  FORCE_COLOR: "0",
  NO_COLOR: "1",
};
const WORKSPACES = resolve(process.env.MOUSHIKOMI_WORKSPACES ?? join(PACKAGE_ROOT, "instances"));
const PORT = Number(process.env.WIZARD_PORT ?? 4310);
const TOKEN = randomBytes(24).toString("hex");
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

checkNodeVersion();
mkdirSync(WORKSPACES, { recursive: true });

// ---- デプロイの実行（同時に1つだけ） ----
/** @type {{ workerName: string, state: string, lines: string[], loginUrl?: string, appUrl?: string, listeners: Set<Function>, child?: any } | null} */
let job = null;

/**
 * ウィザードで入力された秘密値（Turnstile の鍵など）。公開が終わったら `void secret put` で入れる。
 * ディスクには書かず、このプロセスのメモリにだけ持つ（ウィザードを閉じたら入力し直し）
 * @type {Map<string, Record<string, string>>}
 */
const pendingSecrets = new Map();

const WORKER_NAME = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

/** ワークスペースのパス。名前は必ずここで検査する（パスの外に出る名前を通さない） */
function workspaceDir(workerName) {
  if (typeof workerName !== "string" || !WORKER_NAME.test(workerName)) throw new Error("公開アドレスの名前が正しくありません");
  return join(WORKSPACES, workerName);
}

function workspaceApp(workerName) {
  return join(workspaceDir(workerName), "app");
}

/** void の CLI を非対話で実行する（標準入力に値を渡せる）。出力は返すが、秘密値は出力に含まれない */
function runVoidCli(workerName, args, stdinValue) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [VOID_CLI, ...args], {
      cwd: workspaceApp(workerName),
      env: CHILD_ENV,
    });
    let out = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (out += c));
    child.on("close", (code) => resolvePromise({ ok: code === 0, output: out.replace(ANSI, "") }));
    child.stdin.end(stdinValue ?? "");
  });
}

function newAdminKey() {
  return randomBytes(32).toString("base64url");
}

function readInstance(workerName) {
  const file = join(workspaceDir(workerName), "instance.json");
  return existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : null;
}

function writeInstance(workerName, patch) {
  const file = join(workspaceDir(workerName), "instance.json");
  writeFileSync(file, `${JSON.stringify({ ...readInstance(workerName), ...patch }, null, 2)}\n`);
}

/** 管理画面の合鍵を作り直して secret に入れ、管理画面のリンクを返す（合鍵はどこにも保存しない） */
async function issueAdminLink(workerName, appUrl) {
  const key = newAdminKey();
  const put = await runVoidCli(workerName, ["secret", "put", "ADMIN_KEY"], key);
  if (!put.ok) return { ok: false, output: put.output };
  writeInstance(workerName, { adminKeyIssued: true });
  return { ok: true, url: `${appUrl}/admin?key=${key}`, key };
}

/** 管理画面のリンク（https://…/admin?key=…）から、店舗のアドレスと合鍵を取り出す */
function parseAdminLink(link) {
  let url;
  try {
    url = new URL(String(link ?? "").trim());
  } catch {
    return null;
  }
  const key = url.searchParams.get("key");
  if (url.protocol !== "https:" || url.pathname !== "/admin" || !key) return null;
  return { origin: url.origin, key };
}

/** 店舗に預ける状態（ワークスペースからの相対パス → 中身）。秘密値は含めない */
function collectState(workerName) {
  const ws = workspaceDir(workerName);
  const files = { "instance.json": readFileSync(join(ws, "instance.json"), "utf8") };
  const lock = join(ws, "app/void.lock.json");
  if (existsSync(lock)) files["app/void.lock.json"] = readFileSync(lock, "utf8");
  for (const sub of ["app/db/migrations", "app/db/migrations/meta"]) {
    const dir = join(ws, sub);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)) {
      if (/^[A-Za-z0-9_.-]+\.(sql|json)$/.test(f) && (sub.endsWith("meta") ? f.endsWith(".json") : f.endsWith(".sql"))) {
        files[`${sub}/${f}`] = readFileSync(join(dir, f), "utf8");
      }
    }
  }
  return files;
}

/** 状態を店舗の D1（/admin/instance-state）へ預ける */
async function uploadState(workerName, origin, key) {
  const res = await fetch(`${origin}/admin/instance-state`, {
    method: "PUT",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ files: collectState(workerName) }),
  }).catch(() => null);
  return Boolean(res?.ok);
}

const ALLOWED_STATE_PATH =
  /^(instance\.json|app\/void\.lock\.json|app\/db\/migrations\/[A-Za-z0-9_.-]+\.sql|app\/db\/migrations\/meta\/[A-Za-z0-9_.-]+\.json)$/;

/** 店舗から状態を取り戻し、ワークスペースを作り直す（別の PC で開くとき） */
async function restoreState(adminLink) {
  const parsed = parseAdminLink(adminLink);
  if (!parsed) throw new Error("管理画面のリンクの形が正しくありません（https://…/admin?key=… の形）");
  const res = await fetch(`${parsed.origin}/admin/instance-state`, { headers: { Authorization: `Bearer ${parsed.key}` } }).catch(() => null);
  if (!res) throw new Error("申込フォームに接続できませんでした");
  if (res.status === 403) throw new Error("管理画面のリンクが正しくないか、古くなっています");
  if (!res.ok) throw new Error(`状態を取り戻せませんでした（${res.status}）`);
  const { files } = await res.json();
  if (!files?.["instance.json"]) throw new Error("この申込フォームには、まだ状態が預けられていません");
  const instance = JSON.parse(files["instance.json"]);
  const ws = workspaceDir(instance.workerName);
  for (const [path, content] of Object.entries(files)) {
    if (!ALLOWED_STATE_PATH.test(path) || path.includes("..") || typeof content !== "string") continue;
    const target = join(ws, path);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  // コードは手元のテンプレートから組み直す（記録された構成のまま。公開済みなので差分のみ）
  await compose({
    outDir: ws,
    presetId: instance.presetId,
    extraModules: instance.extraModules ?? [],
    inputs: instance.inputs ?? {},
    workerName: instance.workerName,
    log: () => {},
  });
  writeInstance(instance.workerName, { deployedUrl: instance.deployedUrl ?? parsed.origin, adminKeyIssued: true });
  return { instance: readInstance(instance.workerName), adminLink: String(adminLink).trim() };
}

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07|\r/g;
const URL_RE = /https:\/\/[^\s"'<>)\]]+/g;

function emit(event) {
  for (const send of job.listeners) send(event);
}

function classifyUrl(url) {
  if (/\.workers\.dev\b/.test(url)) return "app";
  if (/dash\.cloudflare\.com|cloudflare\.com\/(oauth|login|authorize)|\/oauth2?\//.test(url)) return "login";
  return null;
}

function startDeploy(workerName, adminLink) {
  const appDir = workspaceApp(workerName);
  if (!existsSync(appDir)) throw new Error("先に構成を組み立ててください");
  // Void のブラウザログインは対話端末を要求するので、疑似端末越しに起動する。
  // macOS の script コマンドは標準入力が端末でないと失敗する（tcgetattr）ため、Python の pty.spawn を使う
  const cmd = [process.execPath, VOID_CLI, "deploy", "--platform", "cloudflare"];
  const PTY = "import pty, sys; sys.exit(pty.spawn(sys.argv[1:]) >> 8)";
  const [file, args] = process.platform === "win32" ? [cmd[0], cmd.slice(1)] : ["python3", ["-c", PTY, ...cmd]];
  const child = spawn(file, args, { cwd: appDir, env: CHILD_ENV });
  job = { workerName, state: "running", lines: [], listeners: job?.listeners ?? new Set(), child };
  // 状態の変化（admin リンクなど）はこの公開の購読者にだけ流す。合鍵入りのリンクは履歴に残さない
  let buffer = "";
  const onData = (chunk) => {
    buffer += String(chunk).replace(ANSI, "");
    const parts = buffer.split("\n");
    buffer = parts.pop() ?? "";
    for (const raw of parts) {
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      job.lines.push(line);
      emit({ type: "line", line });
      for (const url of line.match(URL_RE) ?? []) {
        const kind = classifyUrl(url);
        if (kind === "login" && !job.loginUrl) {
          job.loginUrl = url;
          emit({ type: "login", url });
        }
        if (kind === "app") {
          job.appUrl = url.replace(/\/$/, "");
          emit({ type: "app", url: job.appUrl });
        }
      }
    }
  };
  child.stdout.on("data", onData);
  child.stderr.on("data", onData);
  child.on("close", async (code) => {
    if (buffer.trim()) onData("\n");
    if (code === 0 && job.appUrl) {
      writeInstance(workerName, { deployedUrl: job.appUrl });
      // ウィザードで入力された秘密値を入れる
      for (const [key, value] of Object.entries(pendingSecrets.get(workerName) ?? {})) {
        const put = await runVoidCli(workerName, ["secret", "put", key], value);
        const line = put.ok ? `✓ ${key} を設定しました` : `✗ ${key} の設定に失敗しました`;
        job.lines.push(line);
        emit({ type: "line", line });
        if (!put.ok) {
          for (const l of put.output.split("\n").filter(Boolean)) emit({ type: "line", line: l });
          code = 1;
        }
      }
      if (code === 0) {
        pendingSecrets.delete(workerName);
        let key = parseAdminLink(adminLink)?.key ?? null;
        if (!readInstance(workerName)?.adminKeyIssued) {
          // 初回の公開：管理画面の合鍵を作る（以後の公開では作り直さない。保存したリンクが使え続ける）
          const admin = await issueAdminLink(workerName, job.appUrl);
          if (admin.ok) {
            emit({ type: "admin", url: admin.url });
            key = admin.key;
          } else {
            emit({ type: "line", line: "✗ 管理画面の合鍵の設定に失敗しました" });
            for (const l of admin.output.split("\n").filter(Boolean)) emit({ type: "line", line: l });
            code = 1;
          }
        }
        // 店舗の状態をクラウド側（店舗自身の D1）へ預ける。PC は使い捨てにする
        if (code === 0) {
          const saved = key ? await uploadState(workerName, job.appUrl, key) : false;
          const line = saved
            ? "✓ この申込フォームの設定を、Cloudflare 上に預けました"
            : "✗ 設定を Cloudflare 上に預けられませんでした（管理画面のリンクを入れて、もう一度公開してください）";
          job.lines.push(line);
          emit({ type: "line", line });
          if (!saved) code = 1;
        }
      }
    }
    job.state = code === 0 && job.appUrl ? "succeeded" : "failed";
    emit({ type: "done", state: job.state, appUrl: job.appUrl ?? null });
  });
}

// ---- HTTP ----
function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": "default-src 'self'; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
  });
  res.end(type.startsWith("application/json") ? JSON.stringify(body) : body);
}

async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 64 * 1024) throw new Error("too large");
  }
  return raw ? JSON.parse(raw) : {};
}

function suggestWorkerName() {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = randomBytes(6);
  return `moushikomi-${[...bytes].map((b) => alphabet[b % alphabet.length]).join("")}`;
}

const server = createServer(async (req, res) => {
  try {
    if (!ALLOWED_HOSTS.has(req.headers.host ?? "")) return send(res, 403, { error: "forbidden host" });
    const url = new URL(req.url ?? "/", `http://${req.headers.host}`);

    if (req.method === "GET" && url.pathname === "/") {
      const html = readFileSync(join(HERE, "index.html"), "utf8").replace("__WIZARD_TOKEN__", TOKEN);
      return send(res, 200, html, "text/html; charset=utf-8");
    }
    if (req.method === "GET" && url.pathname === "/wizard.js") {
      return send(res, 200, readFileSync(join(HERE, "wizard.js"), "utf8"), "text/javascript; charset=utf-8");
    }

    if (!url.pathname.startsWith("/api/")) return send(res, 404, { error: "not found" });
    // EventSource はヘッダーを付けられないので、ログの購読だけはクエリでトークンを受ける
    const token = req.headers["x-wizard-token"] ?? (url.pathname === "/api/deploy/events" ? url.searchParams.get("token") : null);
    if (token !== TOKEN) return send(res, 403, { error: "forbidden" });

    if (req.method === "GET" && url.pathname === "/api/catalog") {
      const catalog = await loadCatalog();
      const view = (m) => ({
        id: m.id,
        label: m.label,
        description: m.description,
        required: Boolean(m.required),
        inputs: m.inputs,
        secrets: (m.env ?? []).filter((e) => e.wizard).map((e) => ({ key: e.key, secret: e.secret, ...e.wizard })),
      });
      return send(res, 200, {
        presets: catalog.presets.map((p) => ({ ...p, modules: resolveModules(catalog, p.id).map(view) })),
        modules: catalog.manifests.map(view),
        suggestedWorkerName: suggestWorkerName(),
      });
    }

    if (req.method === "GET" && url.pathname === "/api/instances") {
      // この PC にある店舗（ワークスペース）。更新の入口に使う
      const list = [];
      for (const entry of readdirSync(WORKSPACES, { withFileTypes: true })) {
        if (!entry.isDirectory() || !WORKER_NAME.test(entry.name)) continue;
        const inst = readInstance(entry.name);
        if (!inst) continue;
        list.push({
          workerName: entry.name,
          presetId: inst.presetId,
          extraModules: inst.extraModules ?? [],
          inputs: inst.inputs ?? {},
          deployedUrl: inst.deployedUrl ?? null,
        });
      }
      return send(res, 200, { instances: list });
    }

    if (req.method === "POST" && url.pathname === "/api/compose") {
      if (job?.state === "running") return send(res, 409, { error: "公開の処理中です" });
      const body = await readJson(req);
      const workerName = String(body.workerName ?? "");
      const extraModules = Array.isArray(body.extraModules) ? body.extraModules.map(String) : [];
      const log = [];
      try {
        // 秘密値の検証（入力を求めるものだけ。値はメモリにだけ持つ）
        const catalog = await loadCatalog();
        const enabled = resolveModules(catalog, String(body.presetId ?? ""), extraModules);
        const secrets = {};
        const fieldErrors = {};
        // 公開済みの店舗の更新では、空欄の秘密値は「今の値のまま」とする
        const alreadyDeployed = Boolean(WORKER_NAME.test(workerName) && readInstance(workerName)?.deployedUrl);
        for (const m of enabled) {
          for (const e of (m.env ?? []).filter((x) => x.wizard)) {
            const v = String(body.secrets?.[e.key] ?? "").trim();
            if (!v && e.wizard.required && !alreadyDeployed) fieldErrors[e.key] = `${e.wizard.label}を入力してください`;
            if (v.length > 1024) fieldErrors[e.key] = `${e.wizard.label}が長すぎます`;
            if (v) secrets[e.key] = v;
          }
        }
        if (Object.keys(fieldErrors).length > 0) return send(res, 400, { ok: false, error: "入力に誤りがあります", fieldErrors, log: "" });
        const result = await compose({
          outDir: workspaceDir(workerName),
          presetId: String(body.presetId ?? ""),
          extraModules,
          inputs: body.inputs ?? {},
          workerName,
          log: (s) => log.push(s),
        });
        pendingSecrets.set(workerName, secrets);
        return send(res, 200, { ok: true, log: log.join(""), modules: result.instance.modules });
      } catch (e) {
        return send(res, 400, { ok: false, error: e.message, fieldErrors: e.fieldErrors ?? null, log: log.join("") });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/deploy") {
      if (job?.state === "running") return send(res, 409, { error: "すでに公開の処理中です" });
      const body = await readJson(req);
      try {
        const name = String(body.workerName ?? "");
        const adminLink = typeof body.adminLink === "string" ? body.adminLink : "";
        if (readInstance(name)?.adminKeyIssued && !parseAdminLink(adminLink)) {
          return send(res, 400, { error: "公開済みの申込フォームの更新には、保存してある管理画面のリンクが必要です", needAdminLink: true });
        }
        startDeploy(name, adminLink);
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
      return send(res, 202, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/api/deploy/input") {
      if (job?.state !== "running") return send(res, 409, { error: "公開の処理は動いていません" });
      const body = await readJson(req);
      const keys = { up: "\x1b[A", down: "\x1b[B", enter: "\r", space: " " };
      const data = typeof body.key === "string" && keys[body.key] ? keys[body.key] : typeof body.text === "string" ? `${body.text.slice(0, 200)}\r` : null;
      if (data === null) return send(res, 400, { error: "bad input" });
      job.child.stdin.write(data);
      return send(res, 200, { ok: true });
    }

    if (req.method === "POST" && url.pathname === "/api/restore") {
      if (job?.state === "running") return send(res, 409, { error: "公開の処理中です" });
      const body = await readJson(req);
      try {
        const restored = await restoreState(body.adminLink);
        return send(res, 200, { ok: true, ...restored });
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/admin-link") {
      if (job?.state === "running") return send(res, 409, { error: "公開の処理中です" });
      const body = await readJson(req);
      const workerName = String(body.workerName ?? "");
      const appUrl = readInstance(workerName)?.deployedUrl;
      if (!appUrl) return send(res, 400, { error: "まだ公開されていません" });
      const admin = await issueAdminLink(workerName, appUrl);
      if (!admin.ok) return send(res, 500, { error: "管理画面の合鍵の設定に失敗しました", log: admin.output });
      await uploadState(workerName, appUrl, admin.key);
      return send(res, 200, { ok: true, url: admin.url });
    }

    if (req.method === "GET" && url.pathname === "/api/deploy/events") {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-store", Connection: "keep-alive" });
      const write = (event) => res.write(`data: ${JSON.stringify(event)}\n\n`);
      if (!job) return write({ type: "idle" });
      for (const line of job.lines) write({ type: "line", line });
      if (job.loginUrl) write({ type: "login", url: job.loginUrl });
      if (job.appUrl) write({ type: "app", url: job.appUrl });
      if (job.state !== "running") write({ type: "done", state: job.state, appUrl: job.appUrl ?? null });
      job.listeners.add(write);
      req.on("close", () => job?.listeners.delete(write));
      return;
    }

    return send(res, 404, { error: "not found" });
  } catch (e) {
    return send(res, 500, { error: e instanceof Error ? e.message : String(e) });
  }
});

server.listen(PORT, "127.0.0.1", () => {
  const address = `http://127.0.0.1:${PORT}/`;
  console.log(`セットアップウィザード: ${address}`);
  if (process.env.WIZARD_NO_OPEN !== "1" && process.platform === "darwin") spawn("open", [address], { stdio: "ignore" });
});
