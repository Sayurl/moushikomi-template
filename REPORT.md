# 第1ブロック 完了報告（2026-12-05）

## 結論

ローカル開発環境で **公開フォームから申込1件 → D1 に保存 → 管理画面に1行表示** を実際に通した。
土台は Void 1.13.1（React Pages）で、Hono + Workers への切り替えはしていない。

ただし BRIEF のもう一つの条件「Deploy to Cloudflare の流れに乗る構成」は**満たせたと言えない**。
Void の設定・マイグレーションの持ち方と Deploy ボタンの前提が食い違っており、未解決として
[BLOCKERS.md](BLOCKERS.md) に記録した（本番デプロイは範囲外なので、検証はしていない）。

## 作ったもの

| 場所 | 中身 |
|---|---|
| `package.json` / `vite.config.ts` / `void.config.ts` | Void + `@void/react`。`void` と `@void/react` は 1.13.1 に固定。`lang="ja"`、viewport を既定 head に設定 |
| `db/schema.ts` | `campaigns`（id / name / capacity / deadline / status open・closed / created_at）、`applications`（id / campaign_id / payload JSON / status received→confirmed→accepted / email / created_at） |
| `db/migrations/20261205041028_productive_blink.sql` | `void db generate` の出力に、既定キャンペーン（id=`default`）の INSERT を手で追記。デプロイ直後から受付できるよう、設定作業なしで1件用意する |
| `src/form-definition.ts` | フォーム項目のコード定義（氏名・メールアドレス・申込内容）。zod の検証スキーマもここから組み立てる。email は列に、それ以外は payload に振り分け |
| `pages/index.tsx` / `index.server.ts` | 公開フォーム。項目定義を固定レンダラーで描く1カラム縦フロー。action で検証→保存→`/thanks` へリダイレクト。キャンペーンが open でなければ受付しない |
| `pages/thanks.tsx` | 送信完了ページ |
| `pages/admin/index.tsx` / `index.server.ts` | 申込一覧（1申込=1行、新しい順）。`Cache-Control: private, no-store`、`noindex`。**認証なし**（第2ブロックで Access を前段に付ける前提） |
| `pages/style.css` | CSS 変数でライト／ダーク。720px 以下では一覧の各行をカード状に縦積み |

D1 は `void/db` の import から推論され（バインディング `DB`）、`void.config.ts` に D1 の記述は無い。

## 検証の方法と結果

すべて Node 24.22.2（`nix shell nixpkgs#nodejs_24`）で実行。

1. `npx void db migrate` → 初期マイグレーション1件を適用
2. `npx tsc --noEmit -p .` → エラーなし
3. `npx vite --port 5173` で開発サーバー起動。`curl` で `/` と `/admin` が 200、`/` の title が D1 の既定キャンペーン名「申込受付」から組まれていることを確認（＝SSR から D1 を読めている）
4. Chrome（拡張経由）で `http://localhost:5173/` を開き、氏名「テスト 太郎」、`test@example.com`、申込内容「ローカル検証用のテスト申込です。」を入力して送信 → `/thanks` に遷移
5. `npx void db execute --json "select * from applications"` → 1行保存を確認
   `id=1, campaign_id=default, payload={"name":"テスト 太郎","message":"ローカル検証用のテスト申込です。"}, status=received, email=test@example.com, created_at=2026-12-05 04:11:21`
6. `/admin` をブラウザで開き、同じ1行が表（No. / 受付日時 / 状態「受付」/ メール / 氏名 / 申込内容）で表示されることを目視確認
7. `npx vite build` → 成功（出力は `.cloudflare/output/v1` と `dist/`、いずれも gitignore 対象）

### 確かめていないこと

- **スマホ幅の表示**：ブラウザのウィンドウ縮小がビューポートに反映されず、モバイル表示（一覧のカード化）は目視していない
- ダークモードの見た目
- 検証エラー（不正なメール等）のサーバー側メッセージ表示、締切状態（closed）での拒否。ブラウザ側の `required` / `type=email` が先に止めるため、サーバー側の経路は未通過
- 本番デプロイ（範囲外。Cloudflare への認証も行っていない）

## Void で痛んだ場所

切り分けの結果も添える。記事・コントリビューションの材料として残す。

1. **Node のバージョン下限が CLI で強制される（24.22+）**。手元は nix-darwin の 24.21.0 で、`void` CLI が起動を拒否した。システム設定は触らず `nix shell nixpkgs#nodejs_24` で回避し、`.node-version` と `engines` に下限を書いた。→ Void の仕様。ただし「PC に詳しくない利用者」前提の導入では、ローカル Node のバージョン合わせ自体が離脱点になりうる
2. **既存ディレクトリで `void init` するとスターターが入らない**。`--framework react --starter sqlite` を渡しても、ファイルが1つでもあると「Existing project」扱いになり、React 依存・`@void/react` プラグイン・ページ一式が入らない（「demo code は端末で対話的に」と出る）。空ディレクトリで一度生成して、構成を写して揃えた。→ Void の挙動（フラグが無視される点は未完成寄り）
3. **データ投入用のマイグレーションを作る手段が無い**。`void db generate` は `--name` も custom（空マイグレーション）も受け付けない。既定キャンペーンの INSERT は生成 SQL に手で追記した。`db/seed.ts` は開発用で、デプロイ時には流れない。→ Void の未対応
4. **Deploy ボタンとの食い違い**（[BLOCKERS.md](BLOCKERS.md)）。生成設定を Git に入れない方針と、`void deploy` に閉じたリソース用意・マイグレーション適用が、Deploy ボタン（コミットされた wrangler 設定を読み、wrangler でマイグレーションを流す）と噛み合わない。→ 主に Void の未対応。SPEC がこの二つを一つの流れとして書いていた点は設計側の見落とし
5. npm 11 の install-scripts 承認待ちの警告が大量に出る（workerd、esbuild、better-sqlite3 など）。今回は workerd のバイナリが optional dependency から入ったので動作に影響しなかった。→ npm 側の仕組みで Void の問題ではないが、非技術者には不安を与える出力

Void 由来ではないもの（自分の設計側）:

- 項目定義から zod スキーマを組み立てる箇所で、型を合わせるために `as unknown as` のキャストが要った
- `src/form-definition.ts` をページから import しているため、zod がクライアントバンドルに入っている（約 79KB、gzip 23KB）。定義と検証を分けるか、検証をサーバー側だけに寄せる余地がある

## 次ブロックへの引き継ぎ

- **最初に決めること**：Deploy ボタンへの乗せ方（BLOCKERS.md の選択肢 1〜3）。導入形の大前提なので、Turnstile 等を足す前に決める
- 開発時は `nix shell nixpkgs#nodejs_24 -c npm run dev`（Node 24.22+ が要る）
- 管理画面は現在**無認証**。公開前に Access を前段に置くこと。DESIGN_NOTES の「一覧ではマスク」も未実装
- 受付番号は未導入（今は連番 id のみ）。確認メールを足すときに受付番号の形を決める
- 申込日時は UTC の文字列で保存・表示している。表示の JST 化は未対応
- 項目定義に `email` 型が1つある前提でコードを書いている（`splitForStorage`）
- 第2ブロックの範囲（Turnstile、確認メール、CSV、定員での自動締切）は未着手

## コミット

- `a2f373a` 着手資料（BRIEF / SPEC / DESIGN_NOTES）を追加
- `8c961dc` Void アプリの土台・公開フォーム・D1 スキーマ・管理一覧を追加
- この報告と BLOCKERS.md のコミット
