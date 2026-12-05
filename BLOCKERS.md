# BLOCKERS

第1ブロックのローカル完成（フォーム → D1 → 管理画面）は詰まりなく通った。以下は**ローカルの範囲では止まらなかったが、プロダクトの大前提（Deploy to Cloudflare で clone・手編集なしに導入できる）に対して未解決のまま残っている食い違い**。本番デプロイは今回の範囲外なので、解決は試みず記録して止めている。

## 1. Deploy to Cloudflare ボタンと Void の設定・マイグレーションの持ち方が噛み合わない（未検証・要判断）

### 観測（2026-12-05、void 1.13.1）

- `vite build` の生成物 `dist/ssr/wrangler.json` は D1 を `{"binding":"DB","database_name":"default","database_id":"local"}` で出す。`migrations_dir` は出ない
- Void の方針：生成した Cloudflare 設定（`.void-wrangler.jsonc`、`.cloudflare/`）は Git に入れない（`node_modules/void/docs/integrations/cloudflare.md`）。リソースの用意とマイグレーション適用は `void deploy` が担う（ブラウザでのサインインが前提）
- Cloudflare の Deploy ボタン（https://developers.cloudflare.com/workers/platform/deploy-buttons/ を読んだ範囲）：
  - **リポジトリにある** Wrangler 設定ファイルを読んで必要なリソースを判断し、D1 などを自動で用意して、作った ID を設定に書き戻す
  - deploy コマンドは既定で `npx wrangler deploy`。package.json の `deploy` スクリプトがあればそれを初期値にする（利用者が変更可）
  - D1 マイグレーションは自動では流れない。deploy スクリプトの中で `wrangler d1 migrations apply <BINDING> --remote` を走らせる例が載っている
  - ビルド時にだけ生成される（コミットされない）wrangler 設定を扱えるかは、ページに書かれていない

### 食い違い

| | Deploy ボタンが期待するもの | Void の現状 |
|---|---|---|
| リソース宣言 | リポジトリにコミットされた wrangler 設定 | import から推論し、ビルド時に生成。Git に入れない方針 |
| D1 の ID | ボタン側で用意して設定に書き戻す | `void deploy` が用意して `void.lock.json` に記録 |
| マイグレーション | deploy スクリプトで wrangler に流させる | `void deploy` が `db/migrations/` を `_void_migrations` 表で管理しながら適用 |
| 認証 | ボタンの画面で Cloudflare に接続 | `void deploy` がブラウザでサインイン（または `CLOUDFLARE_API_TOKEN`） |

### 切り分け（暫定）

- **Void の未完成か**：Void には「自分の Cloudflare アカウントへ `void deploy`」と「Void Platform」の2経路しかなく、Deploy ボタン（Workers Builds 経由）向けの出力は文書に無い。この点は Void 側の未対応と見るのが妥当
- **自分の設計ミスか**：「Deploy ボタンに乗せる」という導入形を Void のリソース推論と同時に満たせるかを、着手前に確かめていなかった。SPEC の「Cloudflare の Deploy ボタン／Void のリソース推論でバインディングを自動生成」は、両者が一つの流れで成立する前提で書かれているが、現物を見る限りそれは自明ではない

### 試していないこと（次に確かめる候補）

1. ボタンの deploy コマンドを `npx void deploy --platform cloudflare` にする。Workers Builds の環境で `CLOUDFLARE_API_TOKEN` が使えるか、Void が非対話で動くかは未確認
2. `void build` 後の `dist/ssr/wrangler.json` 相当をリポジトリ直下に置く形（Void の方針に反する。マイグレーション管理表 `_void_migrations` と wrangler の `d1_migrations` が二重になる）
3. Void に Deploy ボタン向けの出力を足す提案（コントリビューションの種）

### 判断が要ること

導入形の大前提に関わるので、どの経路で進めるかは第2ブロックの前に決める必要がある。
