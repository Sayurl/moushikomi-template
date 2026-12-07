# 申込フォームのテンプレート

Google フォームの代わりに使える、申込・受付の仕組みです。あなた自身の Cloudflare アカウント（無料枠）の上で動き、申込のデータはあなたのアカウントの中だけに置かれます。

- フォームで申込を受け付け、受付番号を表示します
- 管理画面で申込を一覧し、状態（受付・確認・確定）を変え、CSV で書き出せます
- 使い方に合わせて機能を足せます（定員と締切での自動締切、受付完了メール、ボット対策）

中身はすべて公開されています。

## はじめ方

**セットアップウィザード**の画面の案内にそって進めると、そのまま公開まで終わります。コマンドを打つ必要はありません。

1. ウィザードを開く（配布版ではアプリを起動すると開きます）
2. 何に使うかを選ぶ（シンプルな申込フォーム／イベント・体験の申込 など）
3. 受付の名前などを入力する
4. 「公開する」を押し、開いた画面で Cloudflare にログインして許可する（アカウントが無ければ、その画面から無料で作れます）
5. 表示された「申込フォーム」と「管理画面のリンク」を保存する

> 開発中のこのリポジトリでは、ウィザードは `npm run wizard` で起動します（Node.js 24.22 以上）。

## ほかの導入方法

- **Deploy to Cloudflare ボタン**：このリポジトリをそのまま既定構成（シンプルな申込フォーム）で立てる経路です。

  [![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Sayurl/moushikomi-template)

  ボタンを押すと GitHub（または GitLab）との接続を求められ、ビルド（`npm run build`）とデプロイが走ります。D1 データベースは名前（`moushikomi`）で自動的に作られます。

  **デプロイのあと、次の3つをダッシュボードで設定するまで、店舗は動きません**（設定が済むまで、申込ページには「準備中です」の案内が出ます。管理画面は開かず、合鍵なしで開いてしまうことはありません）。デプロイの画面で秘密値の入力を求められる場合と、求められずにそのままデプロイされる場合があります。入力を求められたときは同じ値を入れれば、手順1は済んでいます。

  1. Workers & Pages → 作られた Worker → 設定（Settings）→ 変数とシークレット（Variables and Secrets）で、種類を「シークレット（Secret）」にして次の2つを追加する。どちらも32文字以上のランダムな文字列を、パスワード管理アプリで作って保存しておく
     - `ADMIN_KEY`：管理画面の合鍵
     - `BETTER_AUTH_SECRET`：内部ユーザーのログインの署名用
  2. 同じ設定画面のビルド（Build）で、デプロイコマンド（Deploy command）が `npm run deploy` になっているか確かめ、`npx wrangler deploy` なら `npm run deploy` に直す（`npm run deploy` はデプロイのあとにデータベースの表を作ります。`npx wrangler deploy` のままだと表が作られず、フォームがエラーになります）
  3. デプロイ（Deployments）の一覧から、最新のビルドをやり直す（Retry build）

  管理画面は `https://<公開アドレス>/admin?key=<合鍵>` で開きます。
- **リポジトリ + CLI**：開発者向け。`npm run compose -- --out instances/<名前> --preset event ...` で構成を組み、そのフォルダで `void deploy` します

## 構成（開発者・エージェント向け）

| 場所 | 役割 |
|---|---|
| `app/` | アプリのテンプレート（Void / React Pages）。`app/src/modules/` に背骨（core）と着脱できる機能 |
| `app/src/presets.ts` | 「何に使うか」の選択肢と、それぞれで有効にする機能 |
| `tools/compose.mjs` | 構成プログラム。選んだ機能と入力から、アプリのコード構成とデータベースの変更を組み立てる |
| `wizard/` | セットアップウィザード（この PC で動く画面）。裏で構成プログラムと Void を実行する |
| `wrangler.jsonc` | Deploy ボタン経路のデプロイ設定（既定構成用） |
| `deploy/setup-guard.js` | Deploy ボタン経路の入口。設定（秘密値・データベースの表）が済むまで、申込ページに「準備中」の案内を出す |
| `CONTRIBUTION_NOTES.md` | このパッケージが必要とするものと、Void が担う範囲の境界の記録 |

`app/src/composition*.generated.ts`、`app/db/schema.ts`、`app/env.ts`、`app/void.config.ts`、`app/db/migrations/` は構成プログラムが生成します。手で編集しないでください。

## ライセンス

未定
