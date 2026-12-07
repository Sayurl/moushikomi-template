import { useState } from "react";
import "../style.css";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    try {
      await fetch("/api/auth/request-password-reset", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, redirectTo: "/account/reset-password" }),
      });
    } catch { /* Same public response for all addresses. */ }
    setSent(true);
    setBusy(false);
  }
  return <main className="page staff-page">
    <h1>パスワードの再設定</h1>
    {sent ? <p className="notice" role="status">
      該当する場合は再設定メールを送りました。メールをご確認ください。
    </p> : <form className="staff-form" onSubmit={submit}>
      <label>メールアドレス<input required type="email" autoComplete="email"
        value={email} onChange={(event) => setEmail(event.target.value)} /></label>
      <button disabled={busy}>{busy ? "送信中…" : "再設定メールを受け取る"}</button>
    </form>}
    <p><a href="/account/login">ログインへ戻る</a></p>
  </main>;
}
