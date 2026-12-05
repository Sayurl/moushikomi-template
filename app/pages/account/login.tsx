import { useState } from "react";
import "../style.css";

function returnPath(): string {
  const value = new URLSearchParams(location.search).get("returnTo") ?? "/account";
  return value.startsWith("/") && !value.startsWith("//") ? value : "/account";
}

export default function BuyerLoginPage() {
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [code, setCode] = useState(""); const [challenge, setChallenge] = useState(false);
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);
  return <main className="page staff-page">
    <h1>ログイン</h1>
    <form className="staff-form" onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError("");
      try {
        const endpoint = challenge ? "two-factor/verify-totp" : "sign-in/email";
        const response = await fetch(`/api/auth/${endpoint}`, {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify(challenge ? { code } : { email, password }),
        });
        const result = await response.json() as {
          error?: string; twoFactorRedirect?: boolean; user?: { role?: string };
        };
        if (!response.ok) throw new Error(result.error ?? "ログインできませんでした。");
        if (!challenge && result.twoFactorRedirect) { setChallenge(true); return; }
        if (result.user?.role !== "buyer") {
          await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin" });
          throw new Error("買い手アカウントでログインしてください。");
        }
        location.assign(returnPath());
      } catch (cause) { setError(cause instanceof Error ? cause.message : "ログインできませんでした。"); }
      finally { setBusy(false); }
    }}>
      {!challenge ? <>
        <label>メールアドレス<input required type="email" autoComplete="username"
          value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label>パスワード<input required type="password" autoComplete="current-password"
          value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      </> : <label>認証アプリのコード<input required inputMode="numeric" autoComplete="one-time-code"
        value={code} onChange={(e) => setCode(e.target.value)} /></label>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <button disabled={busy}>{challenge ? "確認してログイン" : "ログイン"}</button>
    </form>
    <p><a href="/account/signup">新規登録</a></p>
  </main>;
}
