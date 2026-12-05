# HANDOVER v1（2026-12-05、BRIEF3 進行中）

前のセッションはここで止まった。マージはしていない。master は最新コミットのまま、作業ツリーはクリーン。

## 状態の要約

| 項目 | 状態 | 場所 |
|---|---|---|
| 5a 内部ユーザーと権限 | Codex 実装完了 → レビュー**条件付き合格**（差し戻し1往復で解消）。**未マージ** | `../moushikomi-wt-staff`（ブランチ `feat/staff`、未コミット） |
| 7-1 決済と代金を背骨へ／7-4 銀行振込の入金消込 | Codex 実装完了 → レビュー**条件付き合格**（差し戻し2往復で解消）。**未マージ** | `../moushikomi-wt-payments`（ブランチ `feat/payments`、未コミット） |
| 7-2 リマインド | **未着手**。設計は `docs/design-brief3.md` の7-2。7-1・7-4 の統合後に着手 | — |
| 7-3 領収書・請求書 | **設計のみ**。国税庁の一次資料は確認済み（`docs/receipt-nta-check.md`）。**人の判断待ち**（REPORT.md「判断が要ること」の1〜5、特に4：写しの7年保存と個人情報削除の両立）。判断が出るまで実装しない | — |

Codex のペイン（herdr）：`mk-staff`、`mk-payments` は idle で残っている。統合後に `~/.claude/scripts/herdr-codex.sh close <名前>` で閉じる。

## 5a（staff）レビュー結論

- 指示書 `../moushikomi-wt-staff/.codex-logs/brief.md`、報告 `staff-report.md`
- 確認済み：tsc、`test-staff.mjs`（negative テスト全通過）、既存テスト、全管理ハンドラに requireCapability（change-password のみ意図的に resolveActor のみ）、sign-up 閉鎖、viewer の Better Auth admin 操作は 403
- 差し戻しで直した点：(1) 2FA 未設定・初期パスワード未変更・banned のユーザーが Better Auth の `/api/auth/admin/*` を使えた → `app/auth.ts` の before hook で 403。(2) 最後の有効な owner を無効化・降格できた → 400 で拒否
- **統合時にメインがやること**
  - `npm run build` の check-wrangler が `compatibility_flags`（ルート `wrangler.jsonc` の `nodejs_als` と Void 出力の `nodejs_compat`）不一致で落ちる → ルートの `wrangler.jsonc` を Void の出力に合わせる
  - `tools/compose.mjs` の `COPY_ENTRIES` に `auth.ts` を足す（ワークスペースに写らないため）
  - マイグレーション：既存 core の `20261205074143_material_ultragirl.sql` を消して core＋staff の1本に作り直している。compose を走らせるたびに名前が変わる。統合後に `compose --in-place` で一度だけ再生成し、ワークスペースで適用を確かめる
  - 公開中の店舗（moushikomi-l6tjrb）は Turnstile 構成で、core のマイグレーションは適用済み。更新公開時は差分マイグレーションになることを確認する（新しい表の追加だけのはず）
- **判断が要る点**：`users.manage` を持つ内部ユーザーが、自分や他人を owner にできる（既定では owner しか users.manage を持たないが、権限セットで配ると開く）。レビュワーは「owner の付与・作成は owner だけ」を推奨。メインの判断で入れてよい（非プロダクト的なセキュリティ修正）
- 懸念：秘密値の除去はキー名一致（password/hash/secret/token）。一覧系には backupCodes・totpURI が出ないことは確認済み。Access の実リクエストは未確認

## 7-1／7-4（payments）レビュー結論

- 指示書 `../moushikomi-wt-payments/.codex-logs/brief.md`、報告 `payments-report.md`
- 確認済み：全テスト（7本）、tsc、`npm run build`、compose の requiresInputs／conflictsWith（priceYen 空・stripe と bank-transfer 同時はエラー）、Stripe の参照が core の payments と `campaigns.price_yen` に移り、金額照合・二重処理防止・payment_mismatch 記録は維持
- 差し戻しで直した点：候補確定の改ざん耐性（サーバーでハッシュ再計算・受付番号・状態を照合）、payments 更新と取込行記録の batch 化と changeStatus 失敗時の補償、同一ファイル内で同じ申込の2行目が黙って消える問題、テストの強化、残高なし明細の occurrence を確定時にも使う
- 開発サーバーでの E2E（申込 → 明細取込 → 候補確定 → 再取込で0件）はレビュワーは再実行していない。**統合後にメインで実地確認すること**
- **判断が要る点**：残高列なしの明細で「同一行の何回目か」をファイル単位で数えるため、同じ日・金額・依頼人名の振込が別ファイルに分かれると、2件目が重複として黙って落ちうる。案：重複で落とした件数を画面に出す（推奨、メインで判断してよい）、または残高列を必須にする
- 懸念（低）：Stripe の markPaymentPaid が method で絞っていない。compose --in-place でマイグレーション名が変わる点は staff と同じ

## 統合の順序（推奨）

1. 7-1／7-4 を先に統合（core の schema を触る量が多い）→ 開発サーバーで E2E
2. 5a を統合（auth.ts、COPY_ENTRIES、wrangler.jsonc の修正）→ 配送・Stripe・銀行振込の管理ルートにも requireCapability を足す（5a は統合前のコードに対して作られているので、`/admin/shipping`・`/admin/bank` には入っていない）
3. マイグレーションを再生成して1本に。全テスト・build
4. 7-2 に着手
5. 統合が一区切りしたら、公開中の店舗に更新公開して本番確認（既存の Worker と D1 の更新のみ）

## 残っているブロッカー（BLOCKERS.md）

- 4：確認メールの送信ドメイン（オーナー判断：ドメイン追加か外部配信サービスか）
- 5：Stripe のテストモードの鍵（オーナーの操作）
- 3：Deploy ボタン経路の本番検証（公開リポジトリ待ち）
