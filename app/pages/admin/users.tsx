import { useEffect, useState } from "react";
import "../style.css";
import AdminSignOut from "./AdminSignOut";

type PermissionSet = { id: string; name: string; capabilities: string[] };
type StaffUser = {
  id: string;
  name: string;
  email: string;
  role: string;
  twoFactorEnabled: boolean;
  disabled: boolean;
  permissionSetIds: string[];
};
type State = { users: StaffUser[]; permissionSets: PermissionSet[]; capabilities: string[] };

export default function AdminUsersPage() {
  const [data, setData] = useState<State | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("staff");
  const [temporaryPassword, setTemporaryPassword] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const response = await fetch("/admin/staff", { credentials: "same-origin" });
    if (response.ok) setData(await response.json() as State);
    else setMessage("ユーザー情報を読み込めませんでした。");
  }
  async function update(body: unknown) {
    const response = await fetch("/admin/staff", {
      method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json() as { error?: string; temporaryPassword?: string };
    if (!response.ok) throw new Error(result.error ?? "保存できませんでした。");
    if (result.temporaryPassword) setTemporaryPassword(result.temporaryPassword);
    await load();
  }
  useEffect(() => { void load(); }, []);

  return <main className="page staff-page page-wide">
    <h1>内部ユーザー</h1>
    <AdminSignOut />
    <p><a href="/admin">申込一覧</a> · <a href="/admin/permission-sets">権限セット</a></p>
    {message && <p role="alert" className="field-error">{message}</p>}
    {temporaryPassword && <section className="notice">
      <h2>初期パスワード</h2>
      <p>この画面を離れると再表示できません。利用者へ安全に伝えてください。</p>
      <code>{temporaryPassword}</code>
    </section>}
    <h2>ユーザーを発行</h2>
    <form className="staff-form" onSubmit={async (event) => {
      event.preventDefault(); setMessage("");
      try { await update({ operation: "create-user", name, email, role }); setName(""); setEmail(""); }
      catch (cause) { setMessage(cause instanceof Error ? cause.message : "作成できませんでした。"); }
    }}>
      <label>名前<input required maxLength={100} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <label>
        メールアドレス
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      </label>
      <label>
        ロール
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="owner">owner</option>
          <option value="staff">staff</option>
          <option value="viewer">viewer</option>
        </select>
      </label>
      <button>ユーザーを発行</button>
    </form>
    <h2>登録済みユーザー</h2>
    {!data ? <p>読み込み中…</p> : <div className="staff-list">
      {data.users.map((user) => (
        <UserCard
          key={user.id}
          user={user}
          sets={data.permissionSets}
          onSave={update}
        />
      ))}
    </div>}
  </main>;
}

function UserCard({ user, sets, onSave }: {
  user: StaffUser;
  sets: PermissionSet[];
  onSave: (body: unknown) => Promise<void>;
}) {
  const [role, setRole] = useState(user.role);
  const [setIds, setSetIds] = useState(user.permissionSetIds);
  const [error, setError] = useState("");
  return <article className="staff-card">
    <h3>{user.name}</h3><p>{user.email}</p>
    <p>
      2段階認証：{user.twoFactorEnabled ? "設定済み" : "未設定"}
      · 状態：{user.disabled ? "無効" : "有効"}
    </p>
    <div className="staff-form">
      <label>
        ロール
        <select value={role} onChange={(e) => setRole(e.target.value)}>
          <option value="owner">owner</option>
          <option value="staff">staff</option>
          <option value="viewer">viewer</option>
        </select>
      </label>
      <fieldset>
        <legend>権限セット</legend>
        {sets.map((set) => <label className="check-row" key={set.id}>
          <input
            type="checkbox"
            checked={setIds.includes(set.id)}
            onChange={(event) => setSetIds(event.target.checked
              ? [...setIds, set.id]
              : setIds.filter((id) => id !== set.id))}
          />
          {set.name}
        </label>)}
      </fieldset>
      {error && <p className="field-error" role="alert">{error}</p>}
      <button onClick={async () => {
        try {
          await onSave({ operation: "set-user", userId: user.id, role, permissionSetIds: setIds });
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "保存できませんでした。");
        }
      }}>権限を保存</button>
      <button className="secondary-button" onClick={async () => {
        try {
          await onSave({ operation: "set-disabled", userId: user.id, disabled: !user.disabled });
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "変更できませんでした。");
        }
      }}>{user.disabled ? "有効化" : "無効化"}</button>
      <button
        className="secondary-button"
        disabled={!user.twoFactorEnabled}
        onClick={async () => {
          if (confirm("2段階認証をリセットしますか？")) {
            await onSave({ operation: "reset-2fa", userId: user.id });
          }
        }}
      >2段階認証をリセット</button>
    </div>
  </article>;
}
