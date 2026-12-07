import { useEffect, useState } from "react";
import "../style.css";

export default function VerifiedPage() {
  const [failed, setFailed] = useState(false);
  const [email, setEmail] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => setFailed(new URLSearchParams(location.search).has("error")), []);
  async function resend() {
    try {
      await fetch("/api/auth/send-verification-email", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, callbackURL: "/account/verified" }),
      });
    } catch { /* The public response is address independent. */ }
    setNotice("該当する場合は確認メールを送りました。メールをご確認ください。");
  }
  return <main className="page staff-page">
    <h1>{failed ? "確認リンクを使えません" : "メールアドレスを確認しました"}</h1>
    {failed ? <section className="notice">
      <p>リンクの期限が切れたか、すでに使用されています。</p>
      <label>メールアドレス<input type="email" autoComplete="email" value={email}
        onChange={(event) => setEmail(event.target.value)} /></label>
      <button type="button" onClick={resend}>もう一度送る</button>
      {notice && <p role="status">{notice}</p>}
    </section> : <p>確認が完了しました。ログインしてください。</p>}
    <p><a href="/account/login">ログインへ</a></p>
  </main>;
}
