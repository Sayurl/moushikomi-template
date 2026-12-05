# 買い手アカウント（5b）作業報告

## 実装内容

- 任意モジュール `buyers` を追加し、`buyer_settings` と `buyer_applications` を定義しました。初期値はゲスト可で、管理画面から `settings.manage` 権限で会員必須／ゲスト可を変更できます。
- 公開登録は buyers 有効時にだけ開き、登録リクエストの `role`・`banned`・ban 理由／期限を除去します。Better Auth の既定ロールは `buyer` に変更しました。
- `resolveActor` は owner／staff／viewer 以外を actor として返さず、管理 API の認証 hook も同じ許可ロールに限定しました。buyers 無効時の公開登録拒否は維持しています。
- 買い手の登録・ログイン・任意 TOTP の設定と解除、マイページ、ログアウト、アカウント削除を追加しました。履歴は本人の `buyer_applications` にある申込だけを取得し、削除時はリンク・Better Auth ユーザー／セッションを削除して申込そのものは残します。
- 受付時に会員必須をサーバー側で検査し、ログイン中の買い手の申込をアカウントに紐付けます。管理一覧に会員／ゲストを表示します。

## Better Auth の設定変更

- `admin.defaultRole` を `viewer` から `buyer` に変更しました。内部ユーザーは既存の管理経路で owner／staff／viewer を明示します。
- buyers 有効時だけ `disablePublicSignup` を外し、登録時に内部権限関連の入力を除去する hook を有効化しました。
- 管理系 `/admin/*` API の hook で owner／staff／viewer 以外を拒否します。既存の管理者 MFA 必須条件は維持しました。
- `safeAuthResponses` は維持しています。バックアップコードは認証済み本人の TOTP 設定画面に一度表示します。

## 判断

- 申込テーブルと Better Auth の user テーブルは変更せず、対応関係を buyers モジュールの `buyer_applications` に持たせました。Better Auth のユーザー削除後に対応行を削除し、後処理に失敗した場合は識別情報を含めずエラー名だけログに残します。
- 公開フォームのログイン／登録後は元フォーム `/` に戻します。会員必須の最終判定は画面表示に依存させず受付 action で行います。
- メールアドレス確認、マジックリンク、パスワード再設定は未対応です（店舗の送信手段が無い場合を考慮）。

## 確認結果

- buyers 構成を `.codex-logs/ws` に生成し、5206 で開発サーバーを起動して `scripts/test-buyers.mjs` を実行：成功。role／ban 入力の無視、管理画面と Better Auth 管理 API の拒否、会員同士／ゲストとの履歴分離、会員必須時の未ログイン拒否、削除後のセッション無効化と申込保持を確認しました。
- buyers 無効構成を `.codex-logs/ws-staff` に生成し、5207 で開発サーバーを起動して `scripts/test-staff.mjs` を実行：成功。
- 既存 `scripts/test-admin-guard.mjs`、`test-bank.mjs`、`test-carriers.mjs`、`test-mail.mjs`、`test-reminder.mjs`、`test-shipping.mjs`、`test-status-flow.mjs`、`test-stripe.mjs`：すべて成功。
- buyers 有効 workspace とリポジトリの `app/` で `npx void prepare && npx tsc --noEmit -p .`：成功。
- リポジトリ直下 `npm run build`：成功。Wrangler 構成チェックも成功。

## レビュー指摘への追対応

- `scripts/test-buyers.mjs` で Better Auth 管理 API の `list-users`、`set-role`、`update-user`、`ban-user`、`unban-user`、`create-user`、`set-user-password`、`impersonate-user`、`remove-user` を買い手セッションから呼び、403 と拒否文言を確認します。また通常の `/api/auth/update-user` に role／MFA を送った後も値が変わらないこと、`createdAt` が日付文字列として返ることを確認し、テスト末尾でモードを guest に戻します。
- 管理 API では買い手向けの拒否文言を「この操作は管理者だけが行えます。」に分け、内部ユーザーの MFA／初期パスワード拒否文言は維持しました。`redact()` は配列・プレーンオブジェクトだけを再帰処理し、Date など他の値をそのまま残します。
- `app/routes/admin/staff.ts` の import は相対パスのままです。`npx void prepare` 後も `@auth-schema` の型解決に失敗し、直接生成された `.void/better-auth-schema` から import すると tsc と build が通るためです。この生成物自体はコミット対象にしていません。
- 改訂後の buyers／staff 結合テストをそれぞれ 5206／5207 で再実行し成功しました。既存の unit test 群、tsc、build も再確認しました。

## 生成物

- 指示に従い、リポジトリ `app/db/migrations/`、`app/db/schema.ts`、`app/instance.json`、`app/src/composition*.generated.ts` はコミット対象に含めていません。
