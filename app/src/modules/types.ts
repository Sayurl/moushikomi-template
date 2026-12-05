/**
 * モジュール（背骨＋着脱パーツ）の型。
 *
 * - manifest.ts: 実行時の依存を持たない純データ。セットアップウィザードと構成プログラム（Node）が読む
 * - schema.ts:   そのモジュールのテーブル定義。有効なモジュールの schema だけが db/schema.ts から再エクスポートされ、
 *                マイグレーションはそこから生成される（＝有効化したモジュールのテーブルだけが DB にできる）
 * - index.ts:    サーバー側のフック（受付条件、受付後処理、表示用の情報）
 */

/** ウィザードで集める入力項目 */
export interface ModuleInput {
  key: string;
  label: string;
  type: "text" | "email" | "number" | "datetime" | "select";
  /** select のときの選択肢 */
  options?: { value: string; label: string }[];
  required: boolean;
  help?: string;
  /** Deploy ボタン経路など、入力が無いときに使う既定値 */
  defaultValue?: string;
}

export interface ModuleManifest {
  id: string;
  label: string;
  description: string;
  /** 背骨は常に有効 */
  required?: boolean;
  dependsOn?: string[];
  requiresInputs?: string[];
  conflictsWith?: string[];
  /** このモジュールが使う定期実行ジョブの識別子。構成時に crons/ へ出力する */
  cron?: string;
  /**
   * このモジュールが前提にする状態の流れ（例：決済は「未入金 → 入金済」を含む流れ）。
   * プリセットが流れを決めていないときに、構成プログラムが使う
   */
  statusFlow?: string[];
  inputs: ModuleInput[];
  /**
   * このモジュールが使う環境変数・秘密値。構成プログラムが app/env.ts にまとめる（すべて optional で宣言され、
   * 値が無いときの振る舞いはモジュールが決める）。本番の値は `void secret put` で入れる
   */
  env?: {
    key: string;
    help: string;
    secret: boolean;
    /** セットアップウィザードで入力を求めるか（求めた値はディスクに書かず、公開後に secret として入れる） */
    wizard?: { label: string; help?: string; required: boolean };
  }[];
  /**
   * void.config.ts に足す設定（例：メールの送信元 email.from）。構成プログラムがトップレベルのキー単位で合成する
   */
  voidConfig?: (inputs: Record<string, string>) => Record<string, unknown>;
  /**
   * 初期データの SQL。構成の組み立て時に、ウィザードの入力から1回だけ作られる。
   * 値は必ず quote() を通すこと（構成プログラムが渡す）。
   */
  seed?: (inputs: Record<string, string>, quote: (value: string | number | null) => string) => string[];
}
