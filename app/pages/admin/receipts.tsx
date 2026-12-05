import { useState } from "react";
import type { Props } from "./receipts.server";
import "../style.css";

type Result = { url?: string; receiptNumber?: string; retentionUntil?: string; error?: string };

export default function ReceiptAdminPage({ applications, receipts, campaignId }: Props) {
  const query = `?c=${encodeURIComponent(campaignId)}`;
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit(form: HTMLFormElement) {
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch(form.action, { method: "POST", body: new FormData(form) });
      setResult(await response.json() as Result);
    } catch {
      setResult({ error: "書類を発行できませんでした。" });
    } finally {
      setBusy(false);
    }
  }

  return <main className="page page-wide receipt-admin-page">
    <p><a href={`/admin${query}`}>申込一覧へ戻る</a></p>
    <h1>領収書・請求書</h1>
    <p className="lead">
      発行時点の内容を写しとして保存します。
      領収書は入金済みの申込だけ発行できます。
    </p>
    <section>
      <h2>新しく発行</h2>
      <form action={`/admin/receipts/action${query}`} onSubmit={event => {
        event.preventDefault();
        void submit(event.currentTarget);
      }}>
        <label>申込
          <select name="applicationId" required defaultValue="">
            <option value="" disabled>選択してください</option>
            {applications.map(application => <option key={application.id} value={application.id}>
              {application.receiptCode}（{application.status}）
            </option>)}
          </select>
        </label>
        <div className="button-row">
          <button name="operation" value="invoice" type="submit"
            disabled={busy || applications.length === 0}>請求書を発行</button>
          <button name="operation" value="receipt" type="submit"
            disabled={busy || applications.length === 0}>領収書を発行</button>
        </div>
      </form>
      {result?.error && <p className="field-error" role="alert">{result.error}</p>}
      {result?.url && <p className="notice" role="status">
        {result.receiptNumber}（保存期限 {result.retentionUntil}）<br />
        <a href={result.url}>{result.url}</a>
      </p>}
    </section>
    <section>
      <h2>発行済みの写し</h2>
      {receipts.length === 0 ? <p className="notice">まだ発行済みの書類はありません。</p> : <ul>
        {receipts.map(receipt => <li key={receipt.id}>
          {receipt.receiptNumber}（
            {receipt.documentType === "receipt" ? "領収書" : "請求書"}・
            {receipt.receiptCode}・保存期限 {receipt.retentionUntil}）
          <form className="inline-form" action={`/admin/receipts/action${query}`} onSubmit={event => {
            event.preventDefault();
            void submit(event.currentTarget);
          }}>
            <input type="hidden" name="operation" value="regenerate" />
            <input type="hidden" name="receiptId" value={receipt.id} />
            <button type="submit" disabled={busy}>公開リンクを作り直す</button>
          </form>
        </li>)}
      </ul>}
    </section>
  </main>;
}
