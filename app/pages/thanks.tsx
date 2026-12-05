import type { Props } from "./thanks.server";
import "./style.css";

export default function ThanksPage({ receiptCode, paymentMessage, notices }: Props) {
  return (
    <main className="page">
      <h1>送信が完了しました</h1>
      <p className="lead">お申込みありがとうございます。内容を受け付けました。</p>
      {receiptCode && (
        <div className="receipt">
          <p>受付番号</p>
          <p className="receipt-code">{receiptCode}</p>
          {paymentMessage && <p>{paymentMessage}</p>}
          {notices.map((notice) => <p key={notice}>{notice}</p>)}
          <p className="help">お問い合わせの際は、この番号をお知らせください。この画面を保存しておくと安心です。</p>
        </div>
      )}
    </main>
  );
}
