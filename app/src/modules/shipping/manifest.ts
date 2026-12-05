import type { ModuleManifest } from "../types";

export const manifest: ModuleManifest = {
  id: "shipping",
  label: "配送（送り状）",
  description: "申込から配送会社の送り状データを作り、"
    + "発行した送り状番号を取り込んで、発送のお知らせを送ります。",
  inputs: [
    { key: "senderName", label: "店名・依頼主名", type: "text", required: true },
    { key: "senderPostalCode", label: "依頼主の郵便番号", type: "text", required: true },
    { key: "senderAddress1", label: "依頼主の住所", type: "text", required: true },
    { key: "senderAddress2", label: "依頼主の建物名・部屋番号", type: "text", required: false },
    { key: "senderPhone", label: "依頼主の電話番号", type: "text", required: true },
    { key: "itemName", label: "品名の既定", type: "text", required: true, defaultValue: "お申込みの品" },
  ],
  seed: (inputs, quote) => [
    `INSERT INTO shipping_settings (campaign_id, sender, item_name) VALUES ('default', ${quote(JSON.stringify({
      name: inputs.senderName, postalCode: inputs.senderPostalCode, address1: inputs.senderAddress1,
      address2: inputs.senderAddress2 || "", phone: inputs.senderPhone,
    }))}, ${quote(inputs.itemName || "お申込みの品")});`,
  ],
};
