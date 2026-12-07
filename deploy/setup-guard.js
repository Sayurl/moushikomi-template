// Deploy ボタン経路（wrangler.jsonc）の入口。Void のビルド出力（./index.js）を包む。
//
// この経路では、秘密値なし・マイグレーション未適用のままデプロイされることがある。そのとき公開側の
// `/` と `/c/[id]` は空白の 500 になり、ターミナルを使わない店主にも申込者にも行き止まりになる。
// そこで、公開側のこの2つのルートに限り、設定が済んでいなければ「準備中」の案内（503）を返す。
//
// - 管理画面・API・その他のルートには一切手を出さない（合鍵なしで管理画面が開くことはない）
// - どの秘密値が無いのか、表が無いのかは、画面にもログにも出さない。秘密値は「空でないか」だけを見て、値は読まない
// - 設定が済んでいれば（ADMIN_KEY の有無は問わない）、そのまま Void に渡す
//
// ウィザード（Void）経路はこのファイルを使わない（秘密値もマイグレーションも Void が公開時に用意する）。
// `npm run build` が scripts/build-setup-guard.mjs でこれを app/dist/ssr/setup-guard.js に写し、
// マイグレーションのファイル名の一覧を埋め込む。
import App from "./index.js";

/** ビルド時に app/db/migrations のファイル名で置き換わる */
const MIGRATIONS = /* __MIGRATIONS__ */ [];

const PUBLIC_FORM = /^\/(?:c\/[^/]+\/?)?$/;

let ready = false;

async function isReady(env) {
  if (ready) return true;
  const secret = env.BETTER_AUTH_SECRET;
  if (typeof secret !== "string" || secret.length === 0) return false;
  try {
    const { results } = await env.DB.prepare("SELECT name FROM d1_migrations").all();
    const applied = new Set((results ?? []).map((row) => row.name));
    if (!MIGRATIONS.every((name) => applied.has(name))) return false;
  } catch {
    return false;
  }
  ready = true;
  return true;
}

const PAGE = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex, nofollow">
<title>準備中です</title>
<style>
  :root { color-scheme: light dark; }
  body { margin: 0; font-family: system-ui, -apple-system, "Hiragino Sans", "Noto Sans JP", sans-serif;
    line-height: 1.8; background: Canvas; color: CanvasText; }
  main { max-width: 36rem; margin: 0 auto; padding: 3rem 1.25rem; overflow-wrap: anywhere; }
  h1 { font-size: 1.5rem; margin: 0 0 1rem; }
  section { margin-top: 1.5rem; padding-top: 1rem; border-top: 1px solid color-mix(in srgb, CanvasText 20%, transparent); }
  h2 { font-size: 1rem; margin: 0 0 .25rem; }
  p { margin: 0 0 .5rem; }
  a { color: LinkText; }
</style>
</head>
<body>
<main>
  <h1>準備中です</h1>
  <p>この申込ページは、まだ設定が済んでいません。</p>
  <section>
    <h2>お申込みの方へ</h2>
    <p>お手数ですが、時間をおいてもう一度開いてください。</p>
  </section>
  <section>
    <h2>このページを立てた方へ</h2>
    <p>デプロイのあとの設定が済んでいません。導入の説明の「Deploy to Cloudflare ボタン」にある手順を、最後まで済ませてください。</p>
    <p><a href="https://github.com/Sayurl/moushikomi-template#ほかの導入方法">導入の説明を開く</a></p>
  </section>
</main>
</body>
</html>`;

function setupPage(method) {
  return new Response(method === "HEAD" ? null : PAGE, {
    status: 503,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Robots-Tag": "noindex",
      "Retry-After": "300",
    },
  });
}

export default class extends App {
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (PUBLIC_FORM.test(path) && !(await isReady(this.env))) return setupPage(request.method);
    return super.fetch(request);
  }
}
