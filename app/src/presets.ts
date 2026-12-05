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
  formFields?: import("./form/fields").FormField[];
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
  {
    id: "sales",
    label: "受注販売・直販（発送あり）",
    description: "注文を受け、入金・製作・発送の状態を管理します。",
    modules: ["shipping"],
    statusFlow: ["received", "awaiting_payment", "paid", "in_production", "shipped", "completed"],
    formFields: [
      {
        key: "recipient_name", label: "お届け先の氏名", type: "text", required: true,
        width: "full", role: "recipient_name",
      },
      {
        key: "recipient_kana", label: "氏名のフリガナ", type: "text", required: true,
        width: "full", role: "recipient_kana",
      },
      {
        key: "postal_code", label: "郵便番号", type: "postal_code", required: true,
        width: "half", role: "postal_code",
      },
      {
        key: "phone", label: "電話番号", type: "tel", required: true,
        width: "half", role: "phone",
      },
      {
        key: "address1", label: "住所（都道府県・市区町村・番地）", type: "text", required: true,
        width: "full", role: "address1",
      },
      {
        key: "address2", label: "建物名・部屋番号", type: "text", required: false,
        width: "full", role: "address2",
      },
      { key: "email", label: "メールアドレス", type: "email", required: true, width: "full" },
      { key: "order", label: "ご注文内容", type: "textarea", required: true, width: "full" },
    ],
  },
];

/** Deploy ボタン経路など、ウィザードを通らないときの構成 */
export const DEFAULT_PRESET_ID = "simple";
