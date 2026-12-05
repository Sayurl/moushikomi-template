import { useState } from "react";
import "../style.css";

function returnPath(): string {
  const value = new URLSearchParams(location.search).get("returnTo") ?? "/account";
  return value.startsWith("/") && !value.startsWith("//") ? value : "/account";
}

export default function BuyerSignupPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <main className="page staff-page">
    <h1>買い手アカウントを作成</h1>
    <form className="staff-form" onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError("");
      try {
        const response = await fetch("/api/auth/sign-up/email", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, email, password }),
        });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error ?? "登録できませんでした。");
        location.assign(returnPath());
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
    <p><a href="/account/login">ログイン</a></p>
  </main>;
}
