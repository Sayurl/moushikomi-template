# 買い手メール認証 実装報告

## 実装

- 買い手の新規登録後に24時間・1回限りの確認メールを送信。確認前のパスワードログインを拒否し、画面から確認メールを再送できるようにしました。再送は同一アドレスにつき60秒間隔です。
- 買い手向けの15分・1回限りのマジックリンクと、1時間・1回限りのパスワード再設定を追加。再設定後は既存セッションを無効化します。
- マジックリンクと再設定は買い手だけが対象です。内部ユーザーと2段階認証を設定した買い手にはマジックリンクを送信しません。
- 再送・マジックリンク・再設定の公開応答を揃え、応答時間に最低待ち時間を設けました。認証ライブラリのログ出力を抑制し、アドレスやトークンがログへ出ないようにしています。
- メール未設定時の買い手新規登録を拒否し、指定の日本語メッセージを表示します。
- スマートフォン向けの確認・ログイン・再設定画面を追加しました。ボタンは44px以上です。

## 判断

- 確認済み状態と一回限りのトークン／再送制限は、Better Auth が必要とする背骨の `verification` テーブルに保存します。新しい表・列やマイグレーションは追加していません。
- リンク先は Host ヘッダーではなく、buyers モジュールの必須設定 `BUYER_PUBLIC_URL` から組み立てます。HTTP は拒否し、localhost の開発 URL のみ例外とします。設定欄は既存のウィザード定義で宣言し、`wizard/` と `tools/` は変更していません。
- Void が `mail_settings` を提供するため、構成検証は buyers と `confirm-mail` を含む構成で行いました。

## 確認結果

- `nix shell nixpkgs#nodejs_24 -c sh -lc 'cd app && npx void prepare && npx tsc --noEmit -p .'` 成功。
- `nix shell nixpkgs#nodejs_24 -c npm run build` 成功。setup guard と wrangler 構成チェックも成功。
- `nix shell nixpkgs#nodejs_24 -c node scripts/test-mail.mjs` 成功。
- `scripts/test-buyer-mail.mjs` を Void のローカル受信箱を使って実行。確認前ログイン拒否、確認リンクの再利用不可、60秒再送制限、マジックリンクと再利用拒否、パスワード変更と既存セッション無効化、2段階認証ユーザーの送信抑止、既知・未知アドレスの応答一致を確認しました。内部ユーザーの送信抑止も管理キーを使って確認しました。
- メール未設定の状態で新規登録が拒否され、指定メッセージが返ることを手動確認後、ローカル設定を元に戻しました。
- `scripts/test-staff.mjs` は成功。`scripts/test-buyers.mjs` は `BUYERS_TEST_ADMIN_KEY` が未設定のためスキップされました。
- 375px の DevTools 計測で対象画面の横幅は375px以内、表示されたボタンは44px以上でした。スクリーンショットは `.codex-logs/ws/screenshots/` に保存しています。
- `git diff --check` 成功。実装ファイルの行長を120文字以内に収めました。

## 制限・補足

- `scripts/test-buyer-mail.mjs` はログ内容の個人情報検査用に `BUYER_MAIL_TEST_LOG_FILE` を受け付けます。今回のローカル統合テストではこの変数を指定していないため、ログファイル検査は未実施です。
- 受信箱はローカル Void の開発用受信箱を使用しました。外部メール配信サービスへの実送信は行っていません。

## レビュー指摘への追補

- メール確認前の買い手はセッションを作らず、確認メールを開いてから `sign-in/email` を行うように `scripts/test-buyers.mjs` を修正しました。role 注入拒否など既存の検査は維持しています。
- `requireEmailVerification` の全体適用を外し、buyers 構成で買い手だけを未確認ログイン拒否にしました。内部 staff が `emailVerified = 0` でも、パスワードで2FAチャレンジへ進み、TOTP の後にログインできる結合ケースを追加しました。
- 確認トークンの期限切れ・再使用は、`callbackURL` に `error` を付けて案内画面へ戻します。Magic Link 発行後に2FAが有効化された場合は、検証時に保存済みトークンを消費して拒否し、2FAログインの案内へ戻します。
- Better Auth の `advanced.backgroundTasks.handler` と Cloudflare `waitUntil` を設定し、確認メール、再設定メール、Magic Link の送信を応答から切り離しました。確認メール再送エンドポイントも送信処理を待ちません。
- 結合テストに偽 Host、メール provider `none`（元の値へ復元）、D1 `mail_log` の宛先・リンクトークン不在を追加しました。Magic Link 有効期限は `900` 秒の定数を単体 assert しています。`BUYER_MAIL_TEST_LOG_FILE` を指定したログ検査も成功しました。

### 再テスト結果

テストコード内の assert 呼び出し箇所は `test-buyer-mail.mjs` が73件、`test-buyers.mjs` が38件です。各コマンドの終了コード：

| コマンド | 結果 |
| --- | ---: |
| `tools/compose.mjs` による構成生成（buyers、confirm-mail を含む） | 0 |
| `scripts/test-buyer-mail.mjs`（ローカル受信箱、D1 API、ログファイル指定） | 0 |
| `scripts/test-buyers.mjs`（確認メールを開いてからログイン） | 0 |
| `nix shell nixpkgs#nodejs_24 -c npm run build` | 0 |
| `nix shell nixpkgs#nodejs_24 -c sh -c 'cd app && npx void prepare && npx tsc --noEmit -p .'` | 0 |
| `nix shell nixpkgs#nodejs_24 -c node scripts/test-mail.mjs` | 0 |
| `node --check`（両方の結合テスト）と `git diff --check` | 0 |

5212番ポートは別のIPv6側開発サーバーも使用中だったため、今回の結合テストは組み直した構成のIPv4側 `127.0.0.1:5212` に接続しました。既存サーバーには変更を加えていません。

## 列挙対策の追補

- 未確認買い手のログイン前に資格情報を検証し、正しいパスワードの場合だけ `EMAIL_NOT_VERIFIED` を返します。誤ったパスワードは Better Auth の通常検証に進み、未登録アドレスと同じ `401 INVALID_EMAIL_OR_PASSWORD` になります。内部ユーザーはこの判定から除外されます。
- `scripts/test-buyer-mail.mjs` に3条件の status/code 比較を追加しました。assert 呼び出し箇所は計78件です。
- `scripts/test-buyer-mail.mjs`：終了コード 0（受信箱・D1・サーバーログ検査を含む、5215のローカル開発サーバー）。
- `nix shell nixpkgs#nodejs_24 -c sh -c 'cd app && npx void prepare && npx tsc --noEmit -p .'`：終了コード 0。
- `nix shell nixpkgs#nodejs_24 -c npm run build`：終了コード 0。
- `git diff --check`：終了コード 0。
