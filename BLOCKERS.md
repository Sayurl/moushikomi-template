# BLOCKERS

## 1. 実デプロイ：解消（2026-12-05 15:26）

公開済み。経過と確認は REPORT.md の冒頭。

## 2. 店舗の状態の置き場所：設計からの逸脱 → 是正済み（2026-12-05）

確定済みの設計は「正はクラウド側、ローカルは使い捨て」。これに合わせ、状態を店舗自身の D1（`_instance_state`）に預け、管理画面のリンクで取り戻す形にした。公開中の店舗で、預ける・取り戻すの両方を確かめた。詳細は REPORT.md。

## 3. Deploy ボタン経路の本番検証：残課題（優先度は低い）

- 副経路。本命はウィザード経路（BRIEF2 の前提5）で、そちらは本番で検証済み
- 前提だったリポジトリの公開は済んだ（2026-12-05、https://github.com/Sayurl/moushikomi-template 、CI 成功）。もう「リポジトリ待ち」ではない
- 構成は整えてあり、ローカルでの再現は通っている。ルートの `wrangler.jsonc`、`npm run build` / `npm run deploy`、`.dev.vars.example` の合鍵が対象
- 5a の統合で、`.dev.vars.example` に `BETTER_AUTH_SECRET` を足した（Void の経路は公開時に自動で作るが、wrangler の経路は作らない）。`compatibility_flags` は `nodejs_compat`
- 確かめる点：
  - ボタンが `database_id` の無い `d1_databases` から D1 を用意し、ID を書き戻すか
  - build / deploy の初期値に `npm run build` / `npm run deploy` が入るか
  - Workers Builds が `.node-version`（24.22）を読むか
  - デプロイ時に `ADMIN_KEY` と `BETTER_AUTH_SECRET` の入力を求められるか
  - README にボタンを置く
- 閉じる条件：上の確認を一度通す（エージェントで進められる。他の作業が止まっているときにやる）

## 4. 任意機能の本番確認に使うアカウント内の資産

2026-12-05 に棚卸しした。認可済みの `cf` CLI で、読み取りだけで確認している。

- ゾーン（自分のドメイン）：0件
- Turnstile ウィジェット：棚卸し時点で0件

### Turnstile：解消（2026-12-05 15:50）

- 監督側の了承を得て、`workers.dev` のアドレス宛てにウィジェット `moushikomi-l6tjrb`（managed）を作った
- 鍵は `instances/TURNSTILE_KEYS.json` に置いた（権限 600、git 管理外）。ウィザードの更新から secret に入れた
- 本番で確かめたことは REPORT.md

### 確認メール：オーナーの判断待ち（後回しで了承済み）

- アカウント内に送信ドメインが無いので、本番での送信確認はできない
- 送信は、送り手を差し替えられる形で実装する
  - Cloudflare Email：自分のドメインが要る
  - 外部の配信サービス：API の鍵が要る
  - どちらでも差せるようにし、ローカルで確かめられるところまで進める
- 閉じる条件：オーナーが「ドメインを Cloudflare に追加する」か「外部の配信サービスを使う（サービスと鍵）」を決める

## 5. Stripe のテストモードの鍵（オーナーへの依頼）

- Stripe 決済モジュール（BRIEF3 の6）は、Stripe の SDK を使わず REST API と Webhook の署名検証で実装している。いまは差し替えた fetch と自分で署名した Webhook でしか確かめられていない
- 実際の Checkout（Stripe の決済ページ）を出して、テスト用カードで支払い → Webhook → 入金済、までを確かめるには、オーナーの Stripe アカウントで用意したものが要る
  - **テストモードのシークレットキー**（`sk_test_…`）
  - Webhook の送信先（`https://<公開アドレス>/stripe/webhook`）を登録したときに表示される **Webhook 署名シークレット**（`whsec_…`）
- 鍵の入れ方：ウィザードの更新で「カード決済（Stripe）」を足し、その画面で入れる。鍵は secret に入り、ディスクには残らない
  - エージェントは鍵を見ない形で進められる。オーナーが画面で入れるか、600 権限のファイルで渡してもらえばよい
- Stripe のアカウント作成と鍵の発行は、オーナー本人の操作
- 閉じる条件：テストモードの鍵2つが用意される
