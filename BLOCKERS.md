# BLOCKERS

## 1. Deploy to Cloudflare ボタンでの導入（構成は整えた／本番での成立は未検証）

### 経緯

第1ブロックの初回報告では、これを「Void の設定・マイグレーションの持ち方がボタンと噛み合わない」という Void 起点の問題として書いた。この切り分けは軸が逆だった。
主役は配布パッケージであり、デプロイ設定の保持・マイグレーション・デプロイの流れは**パッケージ自身が最初から持つべき構成要素**で、Void はその中でアプリのビルドと SQL 生成を担う道具の一つにすぎない（2026-12-05、オーナー判断）。
したがって「Void に機能が無いから詰まる」ではなく、「パッケージが必要とするものと、Void が担う範囲の境界をどこに引くか」の問題として扱い直した。境界の詳細は [CONTRIBUTION_NOTES.md](CONTRIBUTION_NOTES.md)。

### 解消したこと（ローカルで確認済み）

- リポジトリ直下を配布単位にした：コミット済みの `wrangler.jsonc`（デプロイ設定の正）と、`npm run build` / `npm run deploy`
- Void アプリは `app/` に置いた。Cloudflare Vite プラグイン 2.0 が Vite のルートにある wrangler 設定を拒否するため、Vite のルートと配布単位のルートを分けた
- マイグレーションの正は `app/db/migrations/*.sql`。デプロイ先の DB への適用は wrangler だけ（`d1_migrations`）。Void の適用器はローカル開発の使い捨て DB にだけ使う
- Void のビルド結果が必要とするバインディングと `wrangler.jsonc` の食い違いは、ビルドの最後で検出して止める
- まっさらな clone から `npm ci` → `npm run build` → `wrangler deploy --dry-run` → `wrangler d1 migrations apply DB --local` → `wrangler dev` でフォーム送信 → D1 保存 → 管理画面表示まで通った（REPORT.md）

### 残っていること（Cloudflare アカウントでの認証が要るため、ここで止めている）

| 未検証の点 | なぜローカルで確かめられないか |
|---|---|
| ボタンが `database_id` の無い `d1_databases` から D1 を用意し、ID を `wrangler.jsonc` に書き戻すか | ボタンの資料にはそう読める記述があるが、ID 省略時の挙動は明記されていない。実アカウントでボタンを押す必要がある |
| ボタンが build / deploy の初期値として `npm run build` / `npm run deploy` を拾うか | Workers Builds の画面でしか見えない |
| Workers Builds が `.node-version`（24.22）を読むか | 同上。読まなければ `postinstall`（`void prepare`）で止まる。その場合はビルド環境変数 `NODE_VERSION` で指定する案内が要る |
| `wrangler deploy` と `migrations apply --remote` の間の短い時間、テーブルが無い状態でフォームが開かれる | 初回だけの窓。実害の大きさは本番で見る |
| ボタンを置く README のリンク先 | 公開リポジトリの URL がまだ無い（リモート未設定） |

### 判断が要ること

なし（進め方はオーナー判断で確定済み）。次は Cloudflare アカウントでボタンを実際に押す検証で、これは人の認証が要る。
