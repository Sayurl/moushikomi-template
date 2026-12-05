import type { ModuleManifest } from "../types";

export const manifest: ModuleManifest = {
  id: "bank-transfer",
  label: "銀行振込",
  description: "申込のあと、振込先をお知らせし、銀行の入出金明細を取り込んで" +
    "入金を確認します。",
  requiresInputs: ["priceYen"],
  conflictsWith: ["stripe"],
  statusFlow: ["received", "awaiting_payment", "paid", "accepted"],
  inputs: [
    { key: "bankName", label: "銀行名", type: "text", required: true },
    { key: "branchName", label: "支店名", type: "text", required: true },
    { key: "accountType", label: "口座種別", type: "select", required: true, defaultValue: "普通",
      options: [{ value: "普通", label: "普通" }, { value: "当座", label: "当座" }] },
    { key: "accountNumber", label: "口座番号", type: "text", required: true, help: "7桁の数字" },
    { key: "accountHolder", label: "口座名義（カナ）", type: "text", required: true },
    {
      key: "deadlineDays", label: "お振込みの期限（日数）", type: "number",
      required: true, defaultValue: "7",
    },
  ],
  seed: (inputs, quote) => [
    `INSERT INTO bank_transfer_settings (campaign_id, account, deadline_days) VALUES ('default', ` +
      `${quote(JSON.stringify({ bankName: inputs.bankName, branchName: inputs.branchName,
        accountType: inputs.accountType || "普通", accountNumber: inputs.accountNumber,
        accountHolder: inputs.accountHolder }))}, ${quote(Number(inputs.deadlineDays || 7))});`,
  ],
};
