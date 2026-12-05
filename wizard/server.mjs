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
import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PACKAGE_ROOT, checkNodeVersion, compose, loadCatalog, resolveModules } from "../tools/compose.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const VOID_CLI = join(PACKAGE_ROOT, "node_modules/void/dist/cli/cli.mjs");
const WORKSPACES = resolve(process.env.MOUSHIKOMI_WORKSPACES ?? join(PACKAGE_ROOT, "instances"));
const PORT = Number(process.env.WIZARD_PORT ?? 4310);
const TOKEN = randomBytes(24).toString("hex");
const ALLOWED_HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);

checkNodeVersion();
mkdirSync(WORKSPACES, { recursive: true });

// ---- デプロイの実行（同時に1つだけ） ----
/** @type {{ workerName: string, state: string, lines: string[], loginUrl?: string, appUrl?: string, listeners: Set<Function>, child?: any } | null} */
let job = null;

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

function startDeploy(workerName) {
  const appDir = join(WORKSPACES, workerName, "app");
  if (!existsSync(appDir)) throw new Error("先に構成を組み立ててください");
  // Void のブラウザログインは対話端末を要求するので、疑似端末（script コマンド）越しに起動する
  const cmd = [process.execPath, VOID_CLI, "deploy", "--platform", "cloudflare"];
  const [file, args] =
    process.platform === "darwin"
      ? ["script", ["-q", "/dev/null", ...cmd]]
      : process.platform === "linux"
        ? ["script", ["-qfec", cmd.map((a) => `'${a.replaceAll("'", "'\\''")}'`).join(" "), "/dev/null"]]
        : [cmd[0], cmd.slice(1)];
  const child = spawn(file, args, { cwd: appDir, env: { ...process.env, FORCE_COLOR: "0", NO_COLOR: "1" } });
  job = { workerName, state: "running", lines: [], listeners: job?.listeners ?? new Set(), child };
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
  child.on("close", (code) => {
    if (buffer.trim()) onData("\n");
    job.state = code === 0 ? "succeeded" : "failed";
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
      return send(res, 200, {
        presets: catalog.presets.map((p) => ({
          ...p,
          modules: resolveModules(catalog, p.id).map((m) => ({ id: m.id, label: m.label, description: m.description, inputs: m.inputs })),
        })),
        suggestedWorkerName: suggestWorkerName(),
      });
    }

    if (req.method === "POST" && url.pathname === "/api/compose") {
      if (job?.state === "running") return send(res, 409, { error: "公開の処理中です" });
      const body = await readJson(req);
      const workerName = String(body.workerName ?? "");
      const log = [];
      try {
        const result = await compose({
          outDir: join(WORKSPACES, workerName),
          presetId: String(body.presetId ?? ""),
          inputs: body.inputs ?? {},
          workerName,
          log: (s) => log.push(s),
        });
        return send(res, 200, { ok: true, log: log.join(""), modules: result.instance.modules });
      } catch (e) {
        return send(res, 400, { ok: false, error: e.message, fieldErrors: e.fieldErrors ?? null, log: log.join("") });
      }
    }

    if (req.method === "POST" && url.pathname === "/api/deploy") {
      if (job?.state === "running") return send(res, 409, { error: "すでに公開の処理中です" });
      const body = await readJson(req);
      try {
        startDeploy(String(body.workerName ?? ""));
      } catch (e) {
        return send(res, 400, { error: e.message });
      }
      return send(res, 202, { ok: true });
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
