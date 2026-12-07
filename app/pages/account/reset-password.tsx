import { useEffect, useState } from "react";
import "../style.css";

export default function ResetPasswordPage() {
  const [token, setToken] = useState("");
  const [invalid, setInvalid] = useState(true);
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const value = params.get("token") ?? "";
    setToken(value);
    setInvalid(params.has("error") || !value);
  }, []);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/auth/reset-password", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token, newPassword: password }),
      });
      if (!response.ok) throw new Error();
      setMessage("パスワードを変更しました。新しいパスワードでログインしてください。");
    } catch {
      setMessage("リンクの期限が切れたか、すでに使用されています。"
        + "再設定をもう一度お申し込みください。");
    }
    setBusy(false);
  }
  return <main className="page staff-page">
    <h1>パスワードの再設定</h1>
    {invalid ? <section className="notice">
      <p>リンクの期限が切れたか、すでに使用されています。</p>
      <a className="account-action" href="/account/forgot-password">もう一度送る</a>
    </section> : <form className="staff-form" onSubmit={submit}>
      <label>新しいパスワード<input required type="password" minLength={8}
        autoComplete="new-password" value={password}
        onChange={(event) => setPassword(event.target.value)} /></label>
      <button disabled={busy}>{busy ? "変更中…" : "パスワードを変更"}</button>
      {message && <p role="status">{message}</p>}
    </form>}
    <p><a href="/account/login">ログインへ戻る</a></p>
  </main>;
}
