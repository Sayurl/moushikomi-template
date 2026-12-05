import { useEffect, useState } from "react";
import "../style.css";

type AuthResult = { totpURI?: string; backupCodes?: string[]; error?: string };

export default function BuyerSecurityPage() {
  const [password, setPassword] = useState(""); const [code, setCode] = useState("");
  const [uri, setUri] = useState(""); const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [enabled, setEnabled] = useState(false); const [error, setError] = useState("");
  useEffect(() => {
    void fetch("/api/auth/get-session", { credentials: "same-origin" })
      .then((response) => response.json() as Promise<{ user?: { twoFactorEnabled?: boolean } } | null>)
      .then((session) => setEnabled(session?.user?.twoFactorEnabled === true));
  }, []);
  async function request(path: string, body: unknown): Promise<AuthResult> {
    const response = await fetch(`/api/auth/${path}`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json() as AuthResult;
    if (!response.ok) throw new Error(result.error ?? "処理できませんでした。");
    return result;
  }
  return <main className="page staff-page">
    <h1>2段階認証</h1>
    <p>設定は任意です。認証アプリの TOTP を利用します。</p>
    {enabled && <form className="staff-form" onSubmit={async (event) => {
      event.preventDefault(); setError("");
      try {
        await request("two-factor/disable", { password });
        setEnabled(false); setPassword("");
      } catch (cause) { setError(cause instanceof Error ? cause.message : "解除できませんでした。"); }
    }}>
      <p className="notice">2段階認証は設定済みです。</p>
      <label>現在のパスワード<input type="password" required autoComplete="current-password"
        value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {error && <p className="field-error">{error}</p>}<button>2段階認証を解除</button>
    </form>}
    {!uri && !enabled && <form className="staff-form" onSubmit={async (event) => {
      event.preventDefault(); setError("");
      try {
        const result = await request("two-factor/enable", { password, method: "totp", issuer: "申込管理" });
        setUri(result.totpURI ?? ""); setBackupCodes(result.backupCodes ?? []);
      } catch (cause) { setError(cause instanceof Error ? cause.message : "設定できませんでした。"); }
    }}>
      <label>現在のパスワード<input type="password" required autoComplete="current-password"
        value={password} onChange={(e) => setPassword(e.target.value)} /></label>
      {error && <p className="field-error">{error}</p>}<button>設定を始める</button>
    </form>}
    {uri && !enabled && <>
      <h2>認証アプリを登録</h2><p>URI またはキーを認証アプリに登録してください。</p>
      <p className="secret-value"><code>{uri}</code></p>
      <h2>バックアップコード</h2>
      <p>このコードは今回だけ表示されます。安全な場所に保管してください。</p>
      <ul className="backup-codes">{backupCodes.map((value) => <li key={value}><code>{value}</code></li>)}</ul>
      <form className="staff-form" onSubmit={async (event) => {
        event.preventDefault(); setError("");
        try { await request("two-factor/verify-totp", { code }); setEnabled(true); setBackupCodes([]); }
        catch (cause) { setError(cause instanceof Error ? cause.message : "確認できませんでした。"); }
      }}>
        <label>認証アプリのコード<input required inputMode="numeric" autoComplete="one-time-code"
          value={code} onChange={(e) => setCode(e.target.value)} /></label>
        {error && <p className="field-error">{error}</p>}<button>コードを確認</button>
      </form>
    </>}
    <p><a href="/account">マイページへ戻る</a></p>
  </main>;
}
