# パッケージが必要とするものと、Void が担う範囲の境界

このリポジトリの主役は**配布パッケージ**であり、Void はその中で使う道具の一つ。
パッケージとして何が要るかを先に置き、そのうえでどこまでを Void に任せ、どこからをパッケージ自身の構成要素として持ったかを記録する。
上流（Void / Cloudflare）への提案と記事の材料を兼ねる。観測はすべて 2026-12-05 時点のもので、バージョンは void 1.13.1、@cloudflare/vite-plugin 2.0.0-rc.7、wrangler 4.171.0。

## 全体の形

Void も Deploy to Cloudflare も、やっていることは同じで、組み立てた構成を Cloudflare へデプロイしている。違うのは**運転手**と**設定の置き場所**だけ。

| 経路 | 運転手 | 設定の置き場所 | 位置づけ |
|---|---|---|---|
| セットアップウィザード | ウィザードが利用者の PC 上で `void deploy` を自動実行 | ワークスペースの `app/void.config.ts` と `void.lock.json` | **本命**（GUI のみで完結。将来 .exe / .dmg の中身） |
| Deploy to Cloudflare ボタン | Workers Builds 上の wrangler（`npm run deploy`） | リポジトリ直下の `wrangler.jsonc` | 開けておく副経路 |
| repo + CLI | 開発者本人 | どちらでも | 外れ値（案内・サポートの対象外） |

```
/（パッケージ）
├── app/                    アプリのテンプレート（Void のルート）
│   ├── src/modules/<id>/   背骨（core）と着脱パーツ（capacity …）。manifest / schema / index
│   ├── src/presets.ts      やりたいこと → 有効にするモジュールの組
│   └── （生成物）src/composition.generated.ts, db/schema.ts, void.config.ts, db/migrations/
├── tools/compose.mjs       構成プログラム：プリセットと入力からコード構成を組み立てる
├── wizard/                 セットアップウィザード（ローカル GUI）
├── wrangler.jsonc          ボタン経路のデプロイ設定（既定構成）
├── scripts/check-wrangler.mjs   ボタン経路用：Void のビルド結果と wrangler.jsonc の照合
└── instances/<名前>/       ウィザードが作るワークスペース（1デプロイ = 1店舗）
```

## 境界ごとの記録

### 1. 設定 = コード構成の組み立て

| | |
|---|---|
| **パッケージが必要とするもの** | 「やりたいこと」の選択から、必要な機能（モジュール）とその DB を含んだアプリを組み上げること。機能を足すときに背骨を触らないこと |
| **Void が担う範囲** | 組み上がったコードのビルド、import からのリソース推論、スキーマ（drizzle）からのマイグレーション生成、デプロイ |
| **境界の置き方** | 組み立てはパッケージの `tools/compose.mjs`。有効なモジュールの一覧（`composition.generated.ts`）、schema の再エクスポート（`db/schema.ts`）、ワーカー名（`void.config.ts`）を書き、マイグレーションの生成は `void db generate` に任せる。初期データ（ウィザードの入力）はモジュールの seed から SQL を作り、生成されたマイグレーションに追記する |
| **観測** | 初回の組み立てでは、有効なモジュールのテーブルだけを持つ初期マイグレーションができる。デプロイ済みのワークスペース（`void.lock.json` あり）を組み直すと、新しく有効にしたモジュールのテーブルと初期データだけの差分マイグレーションが足される（simple → event で確認） |
| **観測（落とし穴）** | Void（drizzle）のマイグレーション名は秒単位の UTC 時刻＋ランダムな語。同じ秒に2つ作ると、語の辞書順で適用順が逆転しうる。構成プログラムが次の秒まで待つことで避けている |
| **上流への提案** | (1) `void db generate --custom` 相当（データ投入用の空マイグレーション）。今は生成された SQL に追記している。(2) マイグレーション名の時刻部分を、同じ秒でも単調に増えるようにする |

### 2. デプロイの運転手と、ログインに対話端末が要ること

| | |
|---|---|
| **パッケージが必要とするもの** | 利用者が CLI を打たずに、画面の操作だけでデプロイまで進むこと。認証はブラウザで行い、認証情報はパッケージ（ウィザード）を通らないこと |
| **Void が担う範囲** | `void deploy --platform cloudflare` がサインイン（ブラウザ）・リソース用意・ビルド・マイグレーション適用・段階的切り替えまでを一手に行う。ID は `void.lock.json` に記録 |
| **境界の置き方** | ウィザードが `void deploy` を子プロセスで起動し、出力を画面に中継する。ログイン用の URL と公開 URL は出力から拾ってボタンにする |
| **観測** | Void の明示的なブラウザログインは「対話端末が必要」とされる（`reference/cli/auth.md`）。ウィザードは macOS / Linux では `script` コマンドで疑似端末を与えて起動している。Windows は未対応（ConPTY 等が要る） |
| **上流への提案** | GUI から呼ぶ用途向けに、ログインを非対話で始めて URL を機械可読で返すモード（例：`void cloudflare login --json`）があると、疑似端末が要らなくなる |

### 3. ボタン経路のデプロイ設定（Vite のルートと配布単位のルート）

| | |
|---|---|
| **パッケージが必要とするもの** | ボタン経路では、リポジトリ直下に wrangler 設定があり、ボタンが D1 を用意して ID を書き戻せること |
| **Void / ツールチェーンの範囲** | Void は推論から設定を生成し、Git に入れない前提。`void.config.ts` がある Void ルートに `wrangler.jsonc` があるとビルドを拒否する。Cloudflare Vite プラグイン 2.0 も、Vite のルートに `wrangler.*` があるとビルドを止める（`cloudflare.config.ts` への移行を求める） |
| **境界の置き方** | Vite / Void のルートを `app/` に下ろし、直下の `wrangler.jsonc` はボタン経路の既定構成専用にする。Void のビルド結果が必要とするバインディングとの食い違いは `scripts/check-wrangler.mjs` が `npm run build` の最後で止める |
| **観測** | `vite build app`（直下から root 指定）だと Void が Build Output を作業ディレクトリ基準で探して失敗する。`cd app && vite build` なら通る |
| **上流への提案** | (Void) Build Output の場所を Vite の root 基準で解決する。(Cloudflare) Deploy ボタンが `cloudflare.config.ts` を読むのかの明記 |

### 4. マイグレーションの適用履歴

| | |
|---|---|
| **パッケージが必要とするもの** | 一つの DB の適用履歴は一つの場所にだけあること |
| **境界の置き方** | 運転手ごとに適用器が一つ。ウィザード経路の DB は Void（`_void_migrations`、`void deploy` が内部エンドポイント経由で適用）。ボタン経路の DB は wrangler（`d1_migrations`）。SQL ファイルの中身は同じ |
| **観測** | Void が生成する SQL の `--> statement-breakpoint` は SQL コメントなので wrangler でも流れる。ワーカー内の `/__void/migrate/*` は `void deploy` の内部トークンが無ければ 401 |
| **注意（運用）** | 一つのインスタンスで運転手を混ぜない（ボタンで立てたものに `void deploy` を使わない、の逆も同じ） |

### 5. インスタンスの状態が利用者の PC に置かれる

| | |
|---|---|
| **パッケージが必要とするもの** | 「PC は消耗品」（DESIGN_NOTES の復旧の設計）。PC が壊れても、新しい PC から同じ店舗を更新できること |
| **Void の範囲** | デプロイ先のリソース ID とマイグレーション履歴を `void.lock.json`（ワークスペース内）に記録する。他の PC から更新するには、この lock が要る |
| **境界の置き方** | **未決**。ワークスペースの状態（`instance.json`、`void.lock.json`、`db/migrations/`）をどこに正として置くかを決める必要がある（BLOCKERS.md） |

### 6. 小さな観測

- ページのアクションで利用者に理由を見せるには、4xx の `text/plain` で返す必要がある（`c.text(reason, 409)`）。JSON で返すと「Action failed with 409 Conflict」という汎用文言になる。クライアントのソース（`void/dist/pages/client.mjs` の `readActionErrorMessage`）で確認。ドキュメントには記載が見当たらない
- Void の CLI は Node 24.22+ / 26.12+ を起動時に強制する。ウィザードは同じ Node で CLI を起動するので、インストーラーに同梱する Node もこの範囲にする必要がある

### 7. 実行時の設定と秘密値の置き場所

| | |
|---|---|
| **パッケージが必要とするもの** | ウィザードの入力（返信先アドレスなど）と、外部サービスの鍵（Turnstile など）を、利用者がファイルを触らずに設定できること。秘密値はディスクに残さないこと |
| **Void の範囲** | `env.ts` で型付きの環境変数を宣言し、本番の値は `void secret put`。平文の変数は `void.config.ts` の `worker.vars` |
| **観測** | `worker.vars` に置いた名前を `env.ts` でサーバーの値として宣言すると、本番ビルドが拒否する（`reference/config.md`）。「型付きで読みたい」なら secret に、「平文でよい」なら vars で `env.ts` に書かない、のどちらかになる |
| **境界の置き方** | 3つに分ける。**店舗の設定（返信先、定員、締切など）は D1 のデータ**にする（モジュールのテーブルに入れ、初期値は構成時の seed。後で管理画面から変えられる）。**秘密値**は `env.ts`（構成プログラムがモジュールの宣言から生成、すべて optional）＋ウィザードが公開後に `void secret put`。値はウィザードのメモリにだけ持つ。**ビルド時に決まるもの**（メールの送信元ドメイン）だけを `void.config.ts` に入れる（モジュールの `voidConfig`） |

### 8. 小さな観測（その2）

- 名前つきアクション（`export const actions = { status: ... }`）を足したあと、クライアントの `action("/admin?status", …)` の URL 型は `void prepare` を走らせるまで更新されない（型エラーになる）
- `reference/api/pages.md` の `ActionResult` へのリンク先（`actions-and-forms.md#action-helper`）が存在しない

### 9. 実デプロイで分かったこと（2026-12-05、ウィザード経由で `void deploy --platform cloudflare`）

| 観測 | パッケージ側の対応 | 上流への提案 |
|---|---|---|
| macOS の `script -q /dev/null` は、標準入力が端末でないと `tcgetattr` で失敗する。GUI から子プロセスとして起動すると必ずこうなる | 疑似端末は Python の `pty.spawn` で作る | 1節の「非対話のログイン」があれば疑似端末自体が要らない |
| `void deploy` は内部で `vite build` をシェルから呼ぶ。`package.json` の無いワークスペースでは PATH に `node_modules/.bin` が無く、exit 127 になる | ウィザードが子プロセスの PATH に、同梱の `node_modules/.bin` と node を入れる | ビルドに使う vite を、PATH ではなく解決したパスで呼ぶ |
| 失敗が D1 の作成後だったが、ID は `void.lock.json` に記録され、再実行で同じ D1 が使われた（重複なし） | ― | よくできている |
| `void secret put` の行き先は `.void/project.json` の platform で決まり、`--platform` が無い。`void deploy --platform cloudflare` だけでは記録されず、secret は Void Platform 宛てになって失敗した | 構成プログラムがワークスペースに `{"platform":"cloudflare"}` を書く | `deploy --platform` の選択を記録する。または `secret put` にも `--platform` を足す |
| 1回目の公開では `workers_dev` / `preview_urls` / `routes` が設定に書かれない。そのあと `secret put` で作られた版には Void のメタデータが無い。2回目の `void deploy` は「ダッシュボードで管理された経路・公開設定」とみなし、`traffic-preservation-unavailable` で止まった（`@void/deploy-cloudflare` の `resolvePreservedTraffic`） | 構成プログラムが `workers_dev: true`、`preview_urls: true`、`routes: []` を必ず明示する | 初回の公開で使った値を設定かメタデータに固定する。secret だけの版でもメタデータを引き継ぐ |

### 10. 破壊的なマイグレーションの判定（2026-12-05）

| 観測 | パッケージ側の対応 | 上流への提案 |
|---|---|---|
| `void db migrate`／`void deploy` は、`INSERT OR REPLACE` と「最上位に `WHERE` の無い `UPDATE … SET`」を破壊的とみなし、`-- void:allow-destructive` が無ければ止める。SQLite の upsert（`INSERT … ON CONFLICT … DO UPDATE SET …`）も後者に当たり、行を消さない初期データの投入まで止まった | 初期データは `ON CONFLICT(…) DO UPDATE SET … WHERE <表>.<主キー> = excluded.<主キー>` と書く（判定を通り、意味も変わらない） | upsert の `DO UPDATE` を「範囲の限られた更新」として扱う。また、文の分割が `;` の単純な分割なので、文字列リテラル中の `;` で誤判定しうる |

### Void に任せたままのもの

アプリのルーティング（Pages）、サーバー側の loader / action と検証、`void/db` による D1 アクセス、スキーマからの型と SQL 生成、ローカル開発サーバー、head の既定値、ウィザード経路のデプロイ全体（リソース用意・マイグレーション・切り替え）。
