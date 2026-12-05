import type { Props } from "./bank.server";
import "../style.css";

export default function BankPage({ configured, campaignId }: Props) {
  const query = `?c=${encodeURIComponent(campaignId)}`;
  return <main className="page bank-page">
    <h1>銀行振込の入金確認</h1>
    {configured ? <>
      <p>銀行の入出金明細 CSV を取り込みます。未照合の明細は保存されません。</p>
      <form method="post" action={`/admin/bank/import${query}`} encType="multipart/form-data">
        <label>明細ファイル<input type="file" name="file" accept=".csv,text/csv" required /></label>
        <button type="submit">明細を照合する</button>
      </form>
    </> : <p className="notice">
      銀行振込の口座設定がありません。構成時の設定を確認してください。
    </p>}
    <p><a href={`/admin${query}`}>申込一覧へ戻る</a></p>
  </main>;
}
