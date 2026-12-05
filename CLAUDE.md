# moushikomi-template 作業ルール

## 監督（Muse）への通知

作業の節目（ブロック完了、判断が必要な詰まり、認証など人手が必要になった時）では、このリポジトリ専用の通知箱へ完了通知を送ること：

```
MUSE_NOTIFY_FROM=moushikomi-template ~/bin/muse-notify-moushikomi "件名" "本文"
```

- 本文はポインタのみ（ブランチ／コミット、REPORT.md・BLOCKERS.md のパス）。要約や判断の prose は書かない。監督は一次情報（ペイン出力、git、レポートファイル）を読んで判断する。
- 通常の muse-notify（YouTube 側の通知箱）には送らないこと。このプロジェクトの通知は上記の専用箱だけを使う。

## 前提と仕様

- 前提と範囲は BRIEF2.md（前提7点を含む）が正。設計の詳細は DESIGN_NOTES.md、v0 の切り口は SPEC.md。
- 区切りごとに git コミットする（ローカルのみ、push しない）。
- 詰まったら切り分けを BLOCKERS.md に書く。前提と衝突したら前提を優先する。
