/**
 * プリセット（やりたいこと）。ウィザードが最初に見せる選択肢で、どのモジュールを有効にするかの組。
 * 純データ（実行時の import なし）。ウィザードと構成プログラムが Node から直接読む。
 */
export interface Preset {
  id: string;
  label: string;
  description: string;
  /** 背骨（core）以外に有効にするモジュール */
  modules: string[];
  /** 申込の状態の流れ（src/status/flow.ts の語彙）。省略時は既定の流れ */
  statusFlow?: string[];
}

export const presets: Preset[] = [
  {
    id: "simple",
    label: "シンプルな申込フォーム",
    description: "名前・メールアドレス・申込内容を受け付けて、一覧で確認します。",
    modules: [],
  },
  {
    id: "event",
    label: "イベント・体験の申込（定員あり）",
    description: "定員に達するか締切を過ぎたら、自動で受付を締め切ります。",
    modules: ["capacity"],
  },
];

/** Deploy ボタン経路など、ウィザードを通らないときの構成 */
export const DEFAULT_PRESET_ID = "simple";
