import { useState } from "react";
import "../style.css";

export default function BuyerSignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [notice, setNotice] = useState("");
  async function resendVerification() {
    setNotice("");
    try {
      await fetch("/api/auth/send-verification-email", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      setNotice("確認メールを再送しました。60秒後にもう一度お試しください。");
    } catch {
      setNotice("確認メールを再送できませんでした。時間をおいてお試しください。");
    }
  }
  return <main className="page staff-page">
    <h1>買い手アカウントを作成</h1>
    {sent ? <section className="notice" aria-live="polite">
      <p>確認メールを送りました。メールのリンクを開いて登録を完了してください。</p>
      <button type="button" disabled={busy} onClick={resendVerification}>確認メールを再送する</button>
      {notice && <p role="status">{notice}</p>}
    </section> : <>
    <form className="staff-form" onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError("");
      try {
        const response = await fetch("/api/auth/sign-up/email", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, password, callbackURL: "/account/verified" }),
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? "登録できませんでした。");
        setSent(true);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "登録できませんでした。"); }
      finally { setBusy(false); }
    }}>
      <label>名前<input required autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>メールアドレス<input required type="email" autoComplete="email"
        value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      <label>パスワード<input required type="password" minLength={8} autoComplete="new-password"
        value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button disabled={busy}>{busy ? "登録中…" : "登録する"}</button>
    </form>
    </>}
    <p><a href="/account/login">ログイン</a></p>
  </main>;
}
