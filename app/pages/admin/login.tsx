import { useState } from "react";
import "../style.css";

type Result = {
  error?: string;
  twoFactorRedirect?: boolean;
  twoFactorMethods?: string[];
  user?: { mustChangePassword?: boolean };
};

export default function AdminLoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [challenge, setChallenge] = useState(false);
  const [backup, setBackup] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const endpoint = challenge
        ? `two-factor/verify-${backup ? "backup-code" : "totp"}`
        : "sign-in/email";
      const response = await fetch(`/api/auth/${endpoint}`, {
        method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(challenge ? { code } : { email, password }),
      });
      const result = await response.json() as Result;
      if (!response.ok) throw new Error(result.error ?? "ログインできませんでした。");
      if (!challenge && result.twoFactorRedirect) {
        setChallenge(true);
        return;
      }
      location.assign(result.user?.mustChangePassword ? "/admin/account/password" : "/admin/account/2fa");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "ログインできませんでした。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page staff-page">
      <h1>管理画面にログイン</h1>
      <p className="lead">内部ユーザーのメールアドレスとパスワードを入力してください。</p>
      <form className="staff-form" onSubmit={submit}>
        {!challenge ? <>
          <label>
            メールアドレス
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            パスワード
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        </> : <>
          <label>
            {backup ? "バックアップコード" : "認証アプリのコード"}
            <input
              autoComplete="one-time-code"
              inputMode="numeric"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button
            className="text-button"
            type="button"
            onClick={() => setBackup(!backup)}
          >
            {backup ? "認証アプリのコードを使う" : "バックアップコードを使う"}
          </button>
        </>}
        {error && <p className="field-error" role="alert">{error}</p>}
        <button disabled={busy}>{challenge ? "確認してログイン" : "ログイン"}</button>
      </form>
    </main>
  );
}
