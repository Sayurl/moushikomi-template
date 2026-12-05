import type { ModuleManifest } from "../types";

export const manifest: ModuleManifest = {
  id: "reminder",
  label: "リマインドメール",
  description: "未入金の申込や開催前の参加者へ、設定した間隔でメールを送ります。",
  dependsOn: ["core"],
  cron: "reminder",
  inputs: [
    {
      key: "paymentReminderEnabled",
      label: "入金のお願い",
      type: "select",
      required: true,
      defaultValue: "no",
      options: [
        { value: "yes", label: "送る" },
        { value: "no", label: "送らない" },
      ],
      help: "状態が「未入金」の申込へ、受付から指定日数ごとに送ります。",
    },
    {
      key: "paymentAfterDays",
      label: "入金のお願いの間隔（日）",
      type: "number",
      required: false,
      defaultValue: "3",
      help: "受付からこの日数後を1回目とし、同じ間隔で送ります。",
    },
    {
      key: "paymentMaxTimes",
      label: "入金のお願いの最大回数",
      type: "number",
      required: false,
      defaultValue: "3",
    },
    {
      key: "eventReminderEnabled",
      label: "開催の案内",
      type: "select",
      required: true,
      defaultValue: "no",
      options: [
        { value: "yes", label: "送る" },
        { value: "no", label: "送らない" },
      ],
      help: "開催日時の何日前に送るかを設定します。",
    },
    {
      key: "eventAt",
      label: "開催日時（UTC）",
      type: "datetime",
      required: false,
      help: "YYYY-MM-DD HH:MM:SS 形式。日本時間では09:00ならUTC 00:00です。",
    },
    {
      key: "eventBeforeDays",
      label: "開催の案内（日）",
      type: "number",
      required: false,
      defaultValue: "1",
      help: "開催日時の何日前に送るか。",
    },
  ],
  seed: (inputs, quote) => [
    `INSERT INTO reminder_settings (campaign_id, payment_enabled, payment_after_days, payment_max_times, event_enabled, event_at, event_before_days) VALUES ('default', ${quote(inputs.paymentReminderEnabled === "yes" ? 1 : 0)}, ${quote(Number(inputs.paymentAfterDays || 3))}, ${quote(Number(inputs.paymentMaxTimes || 3))}, ${quote(inputs.eventReminderEnabled === "yes" ? 1 : 0)}, ${quote(inputs.eventAt || null)}, ${quote(Number(inputs.eventBeforeDays || 1))});`,
  ],
};
