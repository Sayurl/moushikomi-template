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
  const [notice, setNotice] = useState("");
  const [unverified, setUnverified] = useState(false);
  async function requestLink(endpoint: string) {
    setBusy(true); setNotice("");
    try {
      await fetch(`/api/auth/${endpoint}`, {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(endpoint === "sign-in/magic-link"
          ? { email, callbackURL: "/account/magic-link", errorCallbackURL: "/account/magic-link" }
          : { email, callbackURL: "/account/verified" }),
      });
    } catch { /* Keep the public response identical for all addresses. */ }
    setNotice("該当する場合はメールを送りました。メールをご確認ください。");
    setBusy(false);
  }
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
        if (!response.ok) {
          const code = (result as { code?: string }).code ?? "";
          if (code.includes("EMAIL_NOT_VERIFIED")) {
            setUnverified(true);
            throw new Error(
              "メールアドレスの確認が済んでいません。確認メールをご確認ください。",
            );
          }
          throw new Error(result.error ?? "ログインできませんでした。");
        }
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
    {unverified && <button type="button" disabled={busy} onClick={() => requestLink("send-verification-email")}>
      確認メールを再送する
    </button>}
    {notice && <p role="status">{notice}</p>}
    {!challenge && <div className="account-links">
      <button type="button" disabled={busy} onClick={() => requestLink("sign-in/magic-link")}>
        メールでログインリンクを受け取る
      </button>
      <a href="/account/forgot-password">パスワードを忘れた方</a>
    </div>}
    <p><a href="/account/signup">新規登録</a></p>
  </main>;
}
