# パッケージが必要とするものと、Void が担う範囲の境界

このリポジトリの主役は**配布パッケージ**（Deploy to Cloudflare ボタン1つで、clone も設定ファイルの手編集もなしに立つもの）であり、Void はその中で使う道具の一つ。
ここには、パッケージとして何が要るかを先に置いたうえで、どこまでを Void に任せ、どこからをパッケージ自身の構成要素として持ったかを記録する。
上流（Void / Cloudflare）への提案と記事の材料を兼ねる。観測はすべて 2026-12-05、void 1.13.1、@cloudflare/vite-plugin 2.0.0-rc.7、wrangler 4.171.0 時点。

## 全体の形

```
/（配布単位：Deploy ボタンが読むのはここ）
├── wrangler.jsonc          デプロイ設定の正。ボタンが D1 を用意して ID を書き戻す先
├── package.json            build / deploy スクリプト、ボタン画面向けのバインディング説明
├── .node-version           ビルド環境の Node（Void の CLI が 24.22+ を要求）
├── scripts/check-wrangler.mjs   Void のビルド結果と wrangler.jsonc の照合
└── app/（Void が担う範囲：Vite のルート）
    ├── void.config.ts / vite.config.ts
    ├── pages/ src/         アプリ本体
    └── db/schema.ts → db/migrations/*.sql   スキーマから Void が SQL を生成
```

流れ（ボタン経由）: リソース用意（ボタン）→ `npm install` → `npm run build`（Void でビルド → 照合）→ `npm run deploy`（`wrangler deploy` → `wrangler d1 migrations apply DB --remote`）。

## 境界ごとの記録

### 1. デプロイ設定の保持

| | |
|---|---|
| **パッケージが必要とするもの** | 第三者（Deploy ボタン）が読み、用意したリソースの ID を書き戻せる設定が、リポジトリにコミットされていること |
| **Void が担う範囲** | import からバインディングを推論し、ビルド時に設定（`app/dist/ssr/wrangler.json`）を生成する。ID は `void.lock.json` に記録し、生成した設定は Git に入れない前提 |
| **境界の置き方** | デプロイ設定の正はパッケージの `wrangler.jsonc`。Void の生成物はデプロイに使わず、ビルドの最後に `scripts/check-wrangler.mjs` で突き合わせる（Void が新しいバインディングを推論したのに `wrangler.jsonc` に宣言が無ければビルドを止める） |
| **観測** | `void.config.ts` があるプロジェクトでは、ルートに `wrangler.jsonc` があるだけで Void がビルドを拒否する（`config: Run void migrate to move the root Wrangler config into void.config.ts.`）。`void.config.ts` が無ければルートの `wrangler.jsonc` をそのまま使う分岐もある（`cloudflare-config-*.mjs` の `materializeCloudflareConfig`） |
| **上流への提案** | 「コミットされた wrangler 設定を正とし、推論結果はそれとの照合に使う」モードがあると、テンプレート配布の形に直接乗る。少なくとも生成設定と既存設定の差分を出す `void` のサブコマンドがあれば、照合スクリプトはパッケージ側に要らなくなる |

### 2. Vite のルートと配布単位のルートを分ける

| | |
|---|---|
| **パッケージが必要とするもの** | リポジトリ直下に `wrangler.jsonc` があること（ボタンが読む位置） |
| **Void / ツールチェーンの範囲** | Cloudflare Vite プラグイン 2.0 は、Vite のルートに `wrangler.json` / `wrangler.jsonc` / `wrangler.toml` があると `cloudflare.config.ts` へ移行せよとビルドを止める（Void ではなくプラグインの判定） |
| **境界の置き方** | Vite / Void のルートを `app/` に下ろし、リポジトリ直下は配布単位だけを持つ。`node_modules` と `package.json` は直下に一つ |
| **観測** | `vite build app`（直下から root 指定）だと、Void が Build Output（`.cloudflare/output/v1`）を作業ディレクトリ基準で探して失敗する。`cd app && vite build` なら通る。`npm run dev` / `build` / `db:generate` はすべて `cd app` してから実行する |
| **上流への提案** | (Void) Build Output の場所を Vite の root 基準で解決する（作業ディレクトリに依存しない）。(Cloudflare) Deploy ボタンが `cloudflare.config.ts` を読むのか、wrangler 設定のままなのかの明記。プラグインが wrangler 設定を拒否する方向とボタンが wrangler 設定を読む前提が、今は同じリポジトリで両立しない |

### 3. マイグレーション

| | |
|---|---|
| **パッケージが必要とするもの** | デプロイした主体（ボタン経由なら Workers Builds 上の wrangler）がそのままマイグレーションを流せること。一つの DB の適用履歴は一つの場所にだけあること。初期データ（既定キャンペーン）もマイグレーションで入ること |
| **Void が担う範囲** | スキーマ（`app/db/schema.ts`）から SQL を生成する（drizzle）。適用は `void deploy` がワーカー内の `/__void/migrate/*` を内部トークン付きで叩いて行い、履歴を `_void_migrations` 表に持つ。ローカル開発 DB には `void db migrate` |
| **境界の置き方** | **SQL ファイル（`app/db/migrations/*.sql`）がパッケージのマイグレーションの正**。生成は Void に任せ、デプロイ先の DB への適用は常に wrangler（`wrangler.jsonc` の `migrations_dir`、履歴は `d1_migrations` 表）。Void の適用器はローカル開発用の使い捨て DB にだけ使う（DB が別なので、一つの DB に履歴が二つできることはない） |
| **観測** | Void が生成する SQL の `--> statement-breakpoint` は SQL コメントなので wrangler でもそのまま流れる。ファイル名（`20261205041028_*.sql`）の順でも wrangler は正しく並べた。ワーカー内の `/__void/migrate/capabilities` は `void deploy` を使わない限り 401 で閉じている（ローカルで確認） |
| **注意（運用）** | ボタンで立てたインスタンスに `void deploy` を使わない。リポジトリに `void.lock.json` が無いので、Void は既存の D1 を知らずに別のリソースを用意し、別の履歴で適用しようとするはず（推定。試していない） |
| **上流への提案** | (1) `void db generate --custom` 相当（データ投入用の空マイグレーション）。今は生成 SQL に手で INSERT を追記している。(2) 適用器を差し替えられるか、wrangler の `d1_migrations` 形式で履歴を持つ選択肢 |

### 4. デプロイの流れ

| | |
|---|---|
| **パッケージが必要とするもの** | ボタンの既定の流れ（build コマンド → deploy コマンド）だけで、リソース用意 → デプロイ → マイグレーション → フォーム表示まで進むこと。ブラウザでのサインインや CLI 操作を利用者に求めないこと |
| **Void が担う範囲** | `void deploy` は自前でサインイン（ブラウザか `CLOUDFLARE_API_TOKEN`）し、リソース用意・ビルド・マイグレーション・段階的切り替えまでを一手に行う。ボタン（Workers Builds）の流れとは別の経路 |
| **境界の置き方** | デプロイはパッケージの `npm run deploy`（`wrangler deploy && wrangler d1 migrations apply DB --remote`）。Void はビルドまで |
| **失うもの** | `void deploy` の staged 切り替え（新版の確認後に切り替え）と、マイグレーション前の復元点の自動作成。必要になったらパッケージ側で wrangler の versions / D1 Time Travel を使って組む |

### 5. ビルド環境の Node

| | |
|---|---|
| **パッケージが必要とするもの** | ボタン経由のビルド環境で `npm install`（`postinstall: void prepare`）と `npm run build` が通ること |
| **Void の範囲** | CLI が Node 24.22+ / 26.12+ を起動時に強制する |
| **境界の置き方** | `.node-version` に `24.22` を置き、`engines` にも書く。Workers Builds がこれを読むかは**未確認**（アカウントが要る） |

### Void に任せたままのもの

アプリのルーティング（Pages）、サーバー側の loader / action と検証、`void/db` による D1 アクセス、スキーマからの型と SQL 生成、ローカル開発サーバー、head の既定値（`app/void.config.ts`）。いずれもパッケージ側の要件とぶつからない。
