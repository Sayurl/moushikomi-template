# 7-2 リマインドメール実装報告

## 実装内容

- `reminder` モジュールを追加した。
  - 入金のお願い：`awaiting_payment` の申込に対し、受付から `payment_after_days × seq` 日後に最大 `payment_max_times` 回
  - 開催の案内：`confirmed` / `paid` / `accepted` の申込に対し、開催日時の `event_before_days` 日前から開催時刻までに1回
- キャンペーンごとの `reminder_settings` と、送信予約を記録する `reminder_log` を追加した。
- `application_id + kind + seq` の一意制約を作り、送信前に `INSERT ... ON CONFLICT DO NOTHING` で予約する方式にした。予約できた処理だけが送信されるため、Cron の重複実行でも二重送信しない。送信失敗時も予約は残し、既存の `sendMail` 経由で `mail_log` に失敗を記録する。
- Void の `crons/` と `defineScheduled` を使い、`0 0 * * *`（毎日 00:00 UTC = 09:00 JST）を reminder モジュール有効時だけ構成生成するようにした。
- ウィザードから入金通知／開催通知の有効・無効、間隔、最大回数、開催日時、開催前日数を設定できるようにした。
- クライアントに DB 依存を持ち込まないよう、構成一覧用のモジュールと Cron 用 runner を分離した。

## 自律判断した点

- 入金通知の1回目を受付から `payment_after_days` 日後、2回目以降を同じ日数間隔とした。設定値の意味が直感的で、Cron の日次実行とも整合するため。
- 開催通知は開催時刻を過ぎた場合は送らないことにした。Cron が一時停止しても、開催後に古い案内を送らないため。
- 開催日時は既存の構成プログラムと同じ UTC の `YYYY-MM-DD HH:MM:SS` で保存し、ウィザードの入力説明で日本時間との対応を案内した。
- 送信に失敗しても再送しない設計とした。ブリーフの「送る前に行を入れ、入った行だけ送る」「再送はしない」に合わせ、失敗は `mail_log` の監査記録で確認する。
- `reminder` は任意モジュールとした。既存の公開済み構成へ自動でテーブルや Cron を追加せず、ウィザードの追加機能で明示的に有効化できるため。

## テスト結果

- `node scripts/test-admin-guard.mjs` — passed
- `node scripts/test-carriers.mjs` — passed
- `node scripts/test-mail.mjs` — passed
- `node scripts/test-reminder.mjs` — passed
  - トリガ条件、対象状態、最大回数、開催前後の境界を確認
  - 予約済み候補の二重送信防止を確認
  - 送信失敗時の `mail_log` 相当の記録を確認
- `node scripts/test-shipping.mjs` — passed
- `node scripts/test-status-flow.mjs` — passed
- `node scripts/test-stripe.mjs` — passed
- `npx tsc --noEmit --project app/tsconfig.json` — passed
- `npm run build` — passed（既定構成、Wrangler 設定整合性チェックを含む）
- reminder 有効構成の一時ワークスペースでも、migration generator が `reminder_log` の一意 index を含むスキーマを認識し、worker／client build が passed

なお、この環境の Node は `24.21.0` で Void の CLI 要件 `24.22+` を下回るため、reminder 有効構成の生成確認では生成処理を一時的に検証可能な形で実行した。通常の `npm run build` と型チェックは完了している。
