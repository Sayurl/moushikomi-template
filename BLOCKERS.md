# BLOCKERS

## 1. 実デプロイ：解消（2026-12-05 15:26）

公開済み。経過と確認は REPORT.md の冒頭。

## 2. 店舗の状態の置き場所：設計からの逸脱 → 是正済み（2026-12-05）

確定済みの設計は「正はクラウド側、ローカルは使い捨て」。これに合わせ、状態を店舗自身の D1（`_instance_state`）に預け、管理画面のリンクで取り戻す形にした。公開中の店舗で、預ける・取り戻すの両方を確かめた。詳細は REPORT.md。

## 3. Deploy ボタン経路の本番検証：残課題（今回は検証しない）

- 副経路。本命はウィザード経路（BRIEF2 の前提5）で、そちらは本番で検証済み。優先度は下げてある
- ボタンは公開リポジトリの URL を前提にする（リンク先と、Workers Builds が clone する元）。リポジトリはまだ公開されていないので、今回は検証しない
- 構成は整えてあり、ローカルでの再現は通っている。ルートの `wrangler.jsonc`、`npm run build` / `npm run deploy`、`.dev.vars.example` の合鍵が対象
- 公開したら確かめる点：
  - ボタンが `database_id` の無い `d1_databases` から D1 を用意し、ID を書き戻すか
  - build / deploy の初期値に `npm run build` / `npm run deploy` が入るか
  - Workers Builds が `.node-version`（24.22）を読むか
  - デプロイ時に `ADMIN_KEY` の入力を求められるか
  - README にボタンを置く
- 閉じる条件：リポジトリが公開される（人の判断）
