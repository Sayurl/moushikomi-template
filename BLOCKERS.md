# BLOCKERS

## 1. 実デプロイ：解消（2026-12-05 15:26）

公開済み。経過と確認は REPORT.md の冒頭。

## 2. 店舗の状態の置き場所：設計からの逸脱 → 是正済み（2026-12-05）

確定済みの設計は「正はクラウド側、ローカルは使い捨て」。これに合わせ、状態を店舗自身の D1（`_instance_state`）に預け、管理画面のリンクで取り戻す形にした。公開中の店舗で、預ける・取り戻すの両方を確かめた。詳細は REPORT.md。

## 3. Deploy ボタン経路の本番検証：秘密値2つの入力（オーナー）で止めた（2026-12-07）

- 副経路。本命はウィザード経路（BRIEF2 の前提5）で、そちらは本番で検証済み
- 2026-12-07 に最新の master を push した（`7cd631e`。経緯は REPORT.md）。ボタンは今の版を読む
- ボタンの URL（`https://deploy.workers.cloudflare.com/?url=https://github.com/Sayurl/moushikomi-template`）で確認できたこと
  - GitHub 接続は済んでいた（「Connected accounts」に Sayurl）。オーナーの認可の段は不要になった
  - 「Create private Git repository」は**既定でオフ**（写しが public になる）。オンにして進めた
  - D1：「新規（new）」の D1 を用意する欄、名前の初期値 `moushikomi`。`wrangler.jsonc` の説明文も表示
  - Build / Deploy command の初期値は `npm run build` / `npm run deploy`
  - `ADMIN_KEY` と `BETTER_AUTH_SECRET` の入力欄が両方出る（今の版で確認）。どちらも**必須**（空では Deploy が止まる）
- **落とし穴**：Git アカウントを選んだあと、D1 の欄が「新規」から**同じ名前の既存の D1（`moushikomi`）に切り替わった**。アカウントに `moushikomi` という D1 が既にあるため。そのまま進むと既存の D1 につながる。検証では「+ Create new」に戻し、名前を `moushikomi-deploytest-db` にした。README の説明に足すかは要検討（店主のアカウントでは同名の D1 が無ければ起きない）
- **止めた理由**：Deploy には `ADMIN_KEY`（管理画面の合鍵）と `BETTER_AUTH_SECRET` の入力が必須。秘密値をクラウドの画面に入れるのはエージェントでは行わない約束のため、ここはオーナー本人の操作
- 閉じるのに要るもの
  1. （オーナー）ボタンの画面で次を入れて Deploy を押す：Git アカウント Sayurl、private にチェック、Project name `moushikomi-deploytest`、D1 は「+ Create new」で `moushikomi-deploytest-db`（**既存の `moushikomi` や `moushikomi-l6tjrb-db` を選ばない**）、`ADMIN_KEY` は32文字以上のランダムな文字列、`BETTER_AUTH_SECRET` もランダムな文字列
  2. （エージェント）その後の確認：D1 の ID の書き戻し（写しのリポジトリの `wrangler.jsonc`）、Workers Builds が `.node-version` を読むか、マイグレーションの適用、公開 URL の `/`・`/admin` の応答。公開中の店舗（`moushikomi-l6tjrb`）には触れない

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
