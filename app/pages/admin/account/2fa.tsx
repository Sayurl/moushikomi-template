import { useEffect, useState } from "react";
import "../../style.css";
import AdminSignOut from "../AdminSignOut";

type EnableResult = { totpURI?: string; backupCodes?: string[]; error?: string };

export default function TwoFactorSetupPage() {
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [uri, setUri] = useState("");
  const [secret, setSecret] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    void fetch("/api/auth/get-session", { credentials: "same-origin" })
      .then((response) => response.json() as Promise<{ user?: { twoFactorEnabled?: boolean } } | null>)
      .then((state: { user?: { twoFactorEnabled?: boolean } } | null) => {
        if (state?.user?.twoFactorEnabled) location.replace("/admin");
      });
  }, []);

  async function request(path: string, body: unknown): Promise<EnableResult> {
    const response = await fetch(`/api/auth/${path}`, {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json() as EnableResult;
    if (!response.ok) throw new Error(result.error ?? "処理できませんでした。");
    return result;
  }

  async function enable(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const result = await request("two-factor/enable", { password, method: "totp", issuer: "申込管理" });
      if (!result.totpURI || !result.backupCodes) throw new Error("2段階認証を開始できませんでした。");
      setUri(result.totpURI);
      setSecret(new URL(result.totpURI).searchParams.get("secret") ?? "");
      setCodes(result.backupCodes);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "処理できませんでした。");
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await request("two-factor/verify-totp", { code });
      setReady(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "コードを確認できませんでした。");
    }
  }

  return (
    <main className="page staff-page">
      <h1>2段階認証の設定</h1>
      <AdminSignOut />
      {ready ? <>
        <p className="notice">設定が完了しました。管理画面を利用できます。</p>
        <a className="button-link" href="/admin">申込一覧へ</a>
      </> : !uri ? <>
        <p className="lead">
          管理画面を使う前に、認証アプリとバックアップコードを設定してください。
        </p>
        <form className="staff-form" onSubmit={enable}>
          <label>
            現在のパスワード
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="field-error" role="alert">{error}</p>}
          <button>設定を始める</button>
        </form>
      </> : <>
        <h2>認証アプリを登録</h2>
        <p>アプリで URI を読み込むか、キーを手動で入力してください。</p>
        <label className="secret-value">otpauth URI<code>{uri}</code></label>
        <label className="secret-value">設定キー<code>{secret}</code></label>
        <h2>バックアップコード</h2>
        <p>
          このコードはこの画面で一度だけ表示されます。{" "}
          安全な場所に保管してください。
        </p>
        <ul className="backup-codes">{codes.map((value) => <li key={value}><code>{value}</code></li>)}</ul>
        <form className="staff-form" onSubmit={verify}>
          <label>
            認証アプリのコード
            <input
              autoComplete="one-time-code"
              inputMode="numeric"
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          {error && <p className="field-error" role="alert">{error}</p>}
          <button>コードを確認して設定</button>
        </form>
      </>}
    </main>
  );
}
