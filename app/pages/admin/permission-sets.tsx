import { useEffect, useState } from "react";
import "../style.css";
import AdminSignOut from "./AdminSignOut";

type PermissionSet = { id: string; name: string; capabilities: string[] };
type State = { permissionSets: PermissionSet[]; capabilities: string[] };

export default function PermissionSetsPage() {
  const [data, setData] = useState<State | null>(null);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const [editing, setEditing] = useState("");
  const [error, setError] = useState("");
  async function load() {
    const response = await fetch("/admin/staff", { credentials: "same-origin" });
    if (response.ok) setData(await response.json() as State);
  }
  async function save(body: unknown) {
    const response = await fetch("/admin/staff", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error ?? "保存できませんでした。");
    await load();
  }
  useEffect(() => { void load(); }, []);
  return <main className="page staff-page">
    <h1>権限セット</h1>
    <AdminSignOut />
    <p><a href="/admin/users">内部ユーザー</a> · <a href="/admin">申込一覧</a></p>
    {data?.permissionSets.map((set) => <article className="staff-card" key={set.id}>
      <h2>{set.name}</h2><p>{set.capabilities.join("、") || "権限なし"}</p>
      <button className="secondary-button" onClick={() => {
        setEditing(set.id);
        setName(set.name);
        setSelected(set.capabilities);
      }}>編集</button>
      <button className="secondary-button" onClick={async () => {
        if (confirm("この権限セットを削除しますか？")) {
          await save({ operation: "delete-set", id: set.id });
        }
      }}>削除</button>
    </article>)}
    <h2>{editing ? "権限セットを編集" : "権限セットを作成"}</h2>
    <form className="staff-form" onSubmit={async (event) => {
      event.preventDefault(); setError("");
      try {
        await save({ operation: "save-set", id: editing, name, capabilities: selected });
        setName("");
        setSelected([]);
        setEditing("");
      }
      catch (cause) { setError(cause instanceof Error ? cause.message : "保存できませんでした。"); }
    }}>
      <label>名前<input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></label>
      <fieldset>
        <legend>capability</legend>
        {data?.capabilities.map((capability) => <label className="check-row" key={capability}>
          <input
            type="checkbox"
            checked={selected.includes(capability)}
            onChange={(event) => setSelected(event.target.checked
              ? [...selected, capability]
              : selected.filter((item) => item !== capability))}
          />
          {capability}
        </label>)}
      </fieldset>
      {error && <p className="field-error" role="alert">{error}</p>}<button>保存</button>
    </form>
  </main>;
}
