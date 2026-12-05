import type { Props } from "./shipping.server";
import "../style.css";

const roleNames: Record<string, string> = {
  recipient_name: "お届け先の氏名", postal_code: "郵便番号", address1: "住所", phone: "電話番号",
};

export default function ShippingPage({ campaign, campaignId, settings, candidates, missingRoles }: Props) {
  const query = `?c=${encodeURIComponent(campaignId)}`;
  const sender = settings?.sender ?? {};
  const options = settings?.carrierOptions ?? {};
  return <main className="page shipping-page">
    <h1>配送（送り状）</h1>
    <p className="lead">{campaign?.name ?? ""}</p>
    <section><h2>依頼主と出力設定</h2>
      <form method="post" action={`/admin/shipping/settings${query}`}>
        <label>店名<input name="senderName" required defaultValue={sender.name ?? ""} /></label>
        <label>郵便番号<input name="senderPostalCode" required defaultValue={sender.postalCode ?? ""} /></label>
        <label>住所<input name="senderAddress1" required defaultValue={sender.address1 ?? ""} /></label>
        <label>建物名・部屋番号<input name="senderAddress2" defaultValue={sender.address2 ?? ""} /></label>
        <label>電話番号<input name="senderPhone" required defaultValue={sender.phone ?? ""} /></label>
        <label>品名の既定
          <input name="itemName" required defaultValue={settings?.itemName ?? "お申込みの品"} />
        </label>
        <h3>各社の契約に依存する値</h3>
        {optionFields.map(([key, label]) => <label key={key}>{label}
          <input name={`option_${key}`} defaultValue={options[key] ?? ""} /></label>)}
        <label>既定の温度帯
          <select name="defaultTemperature" defaultValue={settings?.defaultTemperature ?? "normal"}>
            <option value="normal">通常</option><option value="refrigerated">冷蔵</option>
            <option value="frozen">冷凍</option>
          </select>
        </label>
        <button type="submit">設定を保存</button>
      </form>
    </section>
    <section><h2>送り状データを作る</h2>
      {missingRoles.length > 0 ? <div className="notice">
        <p>公開版のフォームに配送で必要な役割がありません。</p>
        <ul>{missingRoles.map(role => <li key={role}>{roleNames[role]}</li>)}</ul>
        <a href={`/admin/form${query}`}>フォームの項目を編集</a>
      </div> : <form method="post" action={`/admin/shipping/export${query}`}>
        <fieldset><legend>対象の申込</legend>
          {candidates.length ? candidates.map(row => <label className="shipping-choice" key={row.id}>
            <input type="checkbox" name="applicationId" value={row.id} />
            {row.receiptCode}（{row.status}）
          </label>) : <p>発送対象の申込はありません。</p>}
        </fieldset>
        <label>配送会社<select name="carrier" required>
          <option value="yamato">ヤマト運輸</option><option value="sagawa">佐川急便</option>
          <option value="japanpost">日本郵便</option>
        </select></label>
        <label>出荷予定日<input name="shipDate" type="date" required /></label>
        <label>温度帯<select name="temperature" defaultValue={settings?.defaultTemperature ?? "normal"}>
          <option value="normal">通常</option><option value="refrigerated">冷蔵</option>
          <option value="frozen">冷凍</option>
        </select></label>
        <button type="submit" disabled={!candidates.length}>送り状データを作る</button>
      </form>}
    </section>
    <section><h2>送り状番号を取り込む</h2>
      <form method="post" action={`/admin/shipping/import${query}`} encType="multipart/form-data">
        <label>配送会社<select name="carrier" required>
          <option value="yamato">ヤマト運輸</option><option value="sagawa">佐川急便</option>
          <option value="japanpost">日本郵便</option>
        </select></label>
        <label>発行済みファイル<input type="file" name="file" accept=".csv,text/csv" required /></label>
        <button type="submit">送り状番号を取り込む</button>
      </form>
    </section>
  </main>;
}

const optionFields = [
  ["invoiceType", "ヤマト：送り状種類（0・2・5）"],
  ["billingCustomerCode", "ヤマト：請求顧客コード"],
  ["fareManagementNumber", "ヤマト：運賃管理番号"],
  ["customerCode", "佐川：お客様コード"],
  ["senderCode", "佐川：ご依頼主コード"],
  ["productType", "日本郵便：郵便種別"],
];
