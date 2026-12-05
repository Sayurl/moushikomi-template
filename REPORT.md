# 第1ブロック 完了報告（2026-12-05）

## 結論

- **公開フォームから申込1件 → D1 に保存 → 管理画面に1行表示**を、ローカルで2通りに通した
  - Void の開発サーバー（開発者が使う経路）
  - 配布設定そのままの `wrangler dev`（Deploy ボタン経由で本番が動くのと同じ設定・同じマイグレーション適用器）
- 配布パッケージとしての構成を整えた。リポジトリ直下の `wrangler.jsonc` がデプロイ設定の正で、Deploy ボタンの流れ（リソース用意 → `npm run build` → `npm run deploy` = デプロイ → マイグレーション適用）に乗る形にした
- **本番での成立は未検証**。Cloudflare アカウントでの認証が要るので、そこで止めている。残っている点は [BLOCKERS.md](BLOCKERS.md)
- 土台は Void 1.13.1（React Pages）。Void はアプリのビルド、スキーマからの SQL 生成、ローカル開発を担い、設定の保持・マイグレーション適用・デプロイの流れはパッケージ側の構成要素として持つ。境界は [CONTRIBUTION_NOTES.md](CONTRIBUTION_NOTES.md)

## 構成

| 場所 | 中身 |
|---|---|
| `wrangler.jsonc` | デプロイ設定の正（コミット対象）。ワーカーは `app/dist/ssr/index.js`（Void のビルド出力、再バンドルなし）、静的ファイルは `app/dist/client`（`/assets/*` はワーカーを通さない）、D1 は binding `DB`・`migrations_dir: app/db/migrations`。`database_id` はボタンが書き戻す前提で置いていない |
| `package.json` | `build`（Void でビルド → 照合）、`deploy`（`wrangler deploy && wrangler d1 migrations apply DB --remote`）、`preview`（配布設定でローカル起動）、`dev`、`db:generate`、`db:migrate:local`。`cloudflare.bindings.DB.description` はボタン画面向けの説明 |
| `scripts/check-wrangler.mjs` | Void のビルド結果（`app/dist/ssr/wrangler.json`）が必要とするバインディング・互換性設定を、`wrangler.jsonc` が満たしているか照合し、ずれていればビルドを止める |
| `.node-version` / `engines` | Node 24.22+（Void の CLI の要求） |
| `app/void.config.ts` / `app/vite.config.ts` | Void + `@void/react`（1.13.1 に固定）。`lang="ja"`、viewport を既定 head に設定 |
| `app/db/schema.ts` | `campaigns`（id / name / capacity / deadline / status open・closed / created_at）、`applications`（id / campaign_id / payload JSON / status received→confirmed→accepted / email / created_at） |
| `app/db/migrations/*.sql` | マイグレーションの正。Void が生成し、既定キャンペーン（id=`default`）の INSERT を手で追記。デプロイ直後から設定作業なしで受付できる |
| `app/src/form-definition.ts` | フォーム項目のコード定義（氏名・メールアドレス・申込内容）。zod の検証スキーマもここから組み立てる。email は列に、それ以外は payload に振り分け |
| `app/pages/index.*` | 公開フォーム。項目定義を固定レンダラーで描く1カラム縦フロー。action で検証 → 保存 → `/thanks` へ。キャンペーンが open でなければ受付しない |
| `app/pages/thanks.*` | 送信完了ページ |
| `app/pages/admin/index.*` | 申込一覧（1申込=1行、新しい順）。`Cache-Control: private, no-store`、`noindex`。**認証なし**（第2ブロックで Access を前段に付ける前提） |
| `app/pages/style.css` | CSS 変数でライト／ダーク。720px 以下では一覧の各行をカード状に縦積み |

`app/` に Vite / Void のルートを分けた理由は、Cloudflare Vite プラグイン 2.0 が Vite のルートにある wrangler 設定を拒否するため（Deploy ボタンはリポジトリ直下の wrangler 設定を読む）。

## 検証の方法と結果

Node は 24.22.2（`nix shell nixpkgs#nodejs_24`）。

### A. 配布設定での流れ（Deploy ボタンが辿るものの再現）

1. まっさらな clone（作業用ディレクトリに `git clone`）で `npm ci` → `postinstall`（`void prepare`）が通る
2. `npm run build` → Void のビルド成功、照合も「一致」
3. `npx wrangler deploy --dry-run` → 14 モジュール、静的ファイル 13、バインディング `env.DB (moushikomi)` と `env.ASSETS`。`database_id` が無い状態でも dry-run は通る
4. `npx wrangler d1 migrations apply DB --local` → 初期マイグレーション1件を適用、`d1_migrations` に記録、`campaigns` に既定キャンペーン
5. `npx wrangler dev`（ルートの `wrangler.jsonc` で起動）
   - `/`、`/admin`、`/thanks` が 200。`/assets/*.css` / `*.js` が正しい Content-Type で 200
   - `/__void/migrate/capabilities` は 401（Void の内部マイグレーション経路は `void deploy` を使わない限り閉じている）
   - Chrome でフォームに「検証 花子」「deploy-check@example.com」「wrangler dev（配布設定）経由のテスト申込です。」を入力して送信 → `/thanks` へ遷移
   - `wrangler d1 execute DB --local` で1行保存を確認（`id=1, campaign_id=default, status=received`、payload に氏名と申込内容）
   - `/admin` に同じ行が表示されることを目視確認。ウィンドウ幅 500px だったので、狭い画面のカード表示もここで確認できた
6. 照合スクリプトの負テスト：`wrangler.jsonc` の D1 binding 名を `DATABASE` に変えると「Void が DB を使うが wrangler.jsonc に宣言が無い」で exit 1。戻すと一致

### B. Void の開発サーバー

- 初回（構成変更前）：`void db migrate` → `vite` 起動 → Chrome で送信 → `void db execute` で1行保存 → `/admin` に1行表示（PC 幅で目視）
- 構成変更後：`app/` で `void db migrate` → `vite` 起動、`/` と `/admin` が 200、title に D1 の既定キャンペーン名が出ることを確認
- `tsc --noEmit` はエラーなし

### 確かめていないこと

- 本番デプロイと Deploy ボタン自体の挙動（BLOCKERS.md の表）
- ダークモードの見た目
- 検証エラー（不正なメール等）のサーバー側メッセージ表示、締切状態（closed）での拒否。ブラウザ側の `required` / `type=email` が先に止めるため、サーバー側の経路は未通過

## 痛んだ場所

パッケージと Void の境界に関わるもの（設定・マイグレーション・デプロイ・Vite ルート・Node）は [CONTRIBUTION_NOTES.md](CONTRIBUTION_NOTES.md) にまとめた。それ以外：

1. **既存ディレクトリで `void init` するとスターターが入らない**。`--framework react --starter sqlite` を渡しても、ファイルが1つでもあると「Existing project」扱いになり、React 依存・`@void/react` プラグイン・ページ一式が入らない。空ディレクトリで一度生成して、構成を写した（Void の挙動。フラグが無視される点は未完成寄り）
2. npm 11 の install-scripts 承認待ちの警告が大量に出る（workerd、esbuild、better-sqlite3 など）。動作には影響しなかったが、非技術者には不安を与える出力（npm 側の仕組み）
3. 自分の設計側：項目定義から zod スキーマを組み立てる箇所で `as unknown as` のキャストが要った。`form-definition.ts` をページから import しているため zod がクライアントバンドルに入っている（約 79KB、gzip 23KB）。定義と検証を分ける余地がある

## 次ブロックへの引き継ぎ

- **最初にやること**：Cloudflare アカウントで Deploy ボタンを実際に押す検証（人の認証が要る）。確かめる点は BLOCKERS.md の表。リポジトリを公開してから README にボタンを置く
- 開発時：`nix shell nixpkgs#nodejs_24 -c npm run dev`（Void の開発サーバー、DB は使い捨て、`cd app && npx void db migrate` で作る）。配布設定での確認は `npm run preview`
- スキーマを変えたら `npm run db:generate` で SQL を生成してコミットする。デプロイ先への適用は `npm run deploy` が wrangler で行う。ボタンで立てたインスタンスに `void deploy` を使わない
- Void が新しいリソース（KV、Queues など）を推論するコードを足したら、`wrangler.jsonc` に宣言を足す。足し忘れは `npm run build` が止める
- 管理画面は現在**無認証**。公開前に Access を前段に置くこと。DESIGN_NOTES の「一覧ではマスク」も未実装
- 受付番号は未導入（今は連番 id のみ）。申込日時は UTC 表示
- 項目定義に `email` 型が1つある前提でコードを書いている（`splitForStorage`）
- 第2ブロックの範囲（Turnstile、確認メール、CSV、定員での自動締切）は未着手

## コミット

- `a2f373a` 着手資料（BRIEF / SPEC / DESIGN_NOTES）を追加
- `8c961dc` Void アプリの土台・公開フォーム・D1 スキーマ・管理一覧を追加
- `748775b` 第1ブロックの完了報告と、Deploy ボタンとの食い違いの記録を追加
- `9083c00` 配布単位をリポジトリ直下に置き、Void アプリを app/ に移す
- この報告・BLOCKERS.md・CONTRIBUTION_NOTES.md の更新
