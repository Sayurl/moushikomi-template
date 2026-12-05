import type { ModuleManifest } from "../types";

function normalizeRegistrationNumber(value: string): string {
  const normalized = value.replaceAll("-", "").replaceAll(" ", "").toUpperCase();
  if (!/^T\d{13}$/.test(normalized)) throw new Error("登録番号はT＋13桁で入力してください");
  return normalized;
}

export const manifest: ModuleManifest = {
  id: "receipt",
  label: "領収書・請求書",
  description: "入金済みの申込には領収書、未入金の申込には請求書を発行し、"
    + "発行時点の写しを法令上必要な期間保存します。",
  requiresInputs: ["priceYen"],
  inputs: [
    { key: "issuerName", label: "発行者名（店名）", type: "text", required: true },
    { key: "issuerAddress", label: "発行者住所", type: "text", required: false },
    {
      key: "registrationNumber", label: "適格請求書発行事業者の登録番号（任意）",
      type: "text", required: false,
      help: "例：T1234567890123。登録を受けていない場合は空欄にします。",
    },
    {
      key: "registrationDate", label: "登録日（任意）", type: "datetime", required: false,
      help: "登録番号を記載する場合に入力します（UTCの YYYY-MM-DD HH:MM:SS）。",
    },
    { key: "itemName", label: "明細名", type: "text", required: true, defaultValue: "お申込みの参加費" },
    {
      key: "taxRate", label: "税率", type: "select", required: true, defaultValue: "10",
      options: [{ value: "10", label: "10%" }, { value: "8", label: "8%（軽減税率）" }],
    },
    {
      key: "simplifiedInvoice", label: "適格簡易請求書を使う", type: "select",
      required: true, defaultValue: "false",
      options: [
        { value: "false", label: "使わない（宛名・税額を記載）" },
        { value: "true", label: "使う（対象事業のみ）" },
      ],
      help: "イベント・体験の申込が対象になるかは、"
        + "店舗の事業内容を確認してください。",
    },
  ],
  seed: (inputs, quote) => {
    const registrationNumber = inputs.registrationNumber
      ? normalizeRegistrationNumber(inputs.registrationNumber) : null;
    if (registrationNumber && !inputs.registrationDate) throw new Error("登録番号には登録日が必要です");
    return [`INSERT INTO receipt_settings `
      + `(campaign_id, issuer_name, issuer_address, registration_number, registration_date, `
      + `simplified_invoice, item_name, tax_rate) VALUES ('default', `
      + `${quote(inputs.issuerName)}, ${quote(inputs.issuerAddress || null)}, `
      + `${quote(registrationNumber)}, ${quote(inputs.registrationDate || null)}, `
      + `${quote(inputs.simplifiedInvoice === "true" ? 1 : 0)}, ${quote(inputs.itemName)}, `
      + `${quote(Number(inputs.taxRate || 10))});`];
  },
};
