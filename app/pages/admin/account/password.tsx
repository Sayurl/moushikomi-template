import { useState } from "react";
import "../../style.css";
import AdminSignOut from "../AdminSignOut";

export default function ChangePasswordPage() {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <main className="page staff-page">
    <h1>初期パスワードを変更</h1>
    <AdminSignOut />
    <p className="lead">管理画面を使う前に、ご自身のパスワードに変更してください。</p>
    <form className="staff-form" onSubmit={async (event) => {
      event.preventDefault(); setError(""); setBusy(true);
      try {
        const response = await fetch("/admin/change-password", {
          method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentPassword, newPassword }),
        });
        if (!response.ok) throw new Error(await response.text());
        location.assign("/admin/account/2fa");
      } catch (cause) { setError(cause instanceof Error ? cause.message : "変更できませんでした。"); }
      finally { setBusy(false); }
    }}>
      <label>
        初期パスワード
        <input
          type="password"
          autoComplete="current-password"
          required
          value={currentPassword}
          onChange={(e) => setCurrentPassword(e.target.value)}
        />
      </label>
      <label>
        新しいパスワード（12文字以上）
        <input
          type="password"
          autoComplete="new-password"
          minLength={12}
          required
          value={newPassword}
          onChange={(e) => setNewPassword(e.target.value)}
        />
      </label>
      {error && <p role="alert" className="field-error">{error}</p>}
      <button disabled={busy}>パスワードを変更</button>
    </form>
  </main>;
}
