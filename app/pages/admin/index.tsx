import { action } from "@void/react";
import { useState } from "react";
import { toJst } from "../../src/admin/csv";
import type { FormField } from "../../src/form/fields";
import { DEFAULT_FLOWS, selectableStatuses, STATUS_LABEL, type Status } from "../../src/status/flow";
import type { Props } from "./index.server";
import AdminSignOut from "./AdminSignOut";
import "../style.css";

const FLOW_CHOICES = [
  { id: "application", label: "申込（受付 → 確認済み → 確定）" },
  { id: "paid_application", label: "決済つき申込（受付 → 未入金 → 入金済 → 確定）" },
  { id: "sales", label: "販売（受付 → 未入金 → 入金済 → 製作中 → 発送済 → 完了）" },
] as const;

/** 管理画面：申込一覧。1申込 = 1行。狭い画面では行がカード状に縦積みになる */
export default function AdminListPage({
  campaign, notes, applications, fields, statusFlow, enabledModuleIds, actor, buyerMode, buyersEnabled,
  campaignId, campaigns,
}: Props) {
  const query = `?c=${encodeURIComponent(campaignId)}`;
  const payloadFields = fields.filter((field: FormField) => field.type !== "email");
  const currentKeys = new Set(payloadFields.map(field => field.key));
  const rowPayloadKeys = applications.flatMap(application => {
    return Object.keys(application.payload ?? {});
  });
  const oldKeys = [...new Set(rowPayloadKeys)]
    .filter(key => !currentKeys.has(key))
    .sort();
  const currentColumns = payloadFields.map(field => ({
    key: field.key,
    label: field.label,
  }));
  const oldColumns = oldKeys.map(key => ({
    key,
    label: `（以前の項目）${key}`,
  }));
  const columns = [...currentColumns, ...oldColumns];

  return (
    <main className="page page-wide">
      <h1>申込一覧</h1>
      <label className="campaign-switcher">キャンペーン
        <select aria-label="キャンペーン" value={campaignId}
          onChange={event => { window.location.href = `/admin?c=${encodeURIComponent(event.target.value)}`; }}>
          {campaigns.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      {actor.capabilities.includes("settings.manage") && (
        <p><a className="button-link" href={`/admin/campaigns${query}`}>キャンペーン管理</a></p>
      )}
      <p className="lead">
        {actor.kind === "user"
          ? `${actor.name} でログイン中`
          : actor.kind === "key"
            ? "合鍵で開いています"
            : "Cloudflare Access で開いています"}
      </p>
      {actor.kind === "user" && <AdminSignOut />}
      <p className="lead">
        {campaign ? `${campaign.name}・${campaign.status === "open" ? "受付中" : "締切"}・` : ""}
        {applications.length} 件
      </p>
      {notes.length > 0 && (
        <ul className="notes">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <p>
        {actor.capabilities.includes("forms.manage") && (
          <a className="button-link" href={`/admin/form${query}`}>フォームの項目を編集</a>
        )}{" "}
        {enabledModuleIds.includes("shipping") && actor.capabilities.includes("shipping.manage") && (
          <a className="button-link" href={`/admin/shipping${query}`}>配送</a>
        )}{" "}
        {enabledModuleIds.includes("receipt")
          && actor.capabilities.includes("payments.view")
          && actor.capabilities.includes("applications.updateStatus") && (
          <a className="button-link" href={`/admin/receipts${query}`}>領収書・請求書</a>
        )}{" "}
        {enabledModuleIds.includes("bank-transfer") &&
          actor.capabilities.includes("payments.view") && actor.capabilities.includes("applications.updateStatus") && (
          <a className="button-link" href={`/admin/bank${query}`}>銀行振込の入金確認</a>
        )}{" "}
        {actor.capabilities.includes("applications.export") && (
          <a className="button-link" href={`/admin/export${query}`} download>CSV で書き出す</a>
        )}{" "}
        {actor.capabilities.includes("users.manage") && (
          <a className="button-link" href="/admin/users">内部ユーザー</a>
        )}{" "}
        {actor.capabilities.includes("users.manage") && (
          <a className="button-link" href="/admin/permission-sets">権限セット</a>
        )}{" "}
        {actor.kind === "user" && <a className="button-link" href="/admin/account/2fa">2段階認証</a>}
      </p>
      {actor.capabilities.includes("settings.manage") && <FlowSelect flow={statusFlow} campaignId={campaignId} />}
      {buyersEnabled && actor.capabilities.includes("settings.manage") && (
        <BuyerModeSelect mode={buyerMode} campaignId={campaignId} />
      )}
      {applications.length === 0 ? (
        <p className="notice">まだ申込はありません。</p>
      ) : (
        <table className="app-table">
          <thead>
            <tr>
              <th scope="col">受付番号</th>
              <th scope="col">受付日時</th>
              <th scope="col">状態</th>
              {buyersEnabled && <th scope="col">申込者</th>}
              <th scope="col">メールアドレス</th>
              {columns.map((f) => (
                <th scope="col" key={f.key}>
                  {f.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {applications.map((a) => (
              <tr key={a.id}>
                <td data-label="受付番号">{a.receiptCode}</td>
                <td data-label="受付日時">{toJst(a.createdAt)}</td>
                <td data-label="状態">
                  {actor.capabilities.includes("applications.updateStatus")
                    ? <StatusSelect id={a.id} status={a.status} flow={statusFlow} campaignId={campaignId} />
                    : STATUS_LABEL[a.status as Status] ?? a.status}
                </td>
                {buyersEnabled && <td data-label="申込者">{a.buyerLinked ? "会員" : "ゲスト"}</td>}
                <td data-label="メールアドレス">{a.email}</td>
                {columns.map((f) => (
                  <td data-label={f.label} key={f.key} className="cell-text">
                    {a.payload[f.key] ?? ""}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}

function StatusSelect({ id, status, flow, campaignId }: {
  id: number; status: string; flow: Status[]; campaignId: string;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="status-cell">
      <select
        aria-label="申込の状態"
        value={status}
        disabled={saving}
        onChange={async (e) => {
          setSaving(true);
          setError(null);
          const result = await action(`/admin?status&c=${encodeURIComponent(campaignId)}` as never, {
            params: {}, data: { id, status: e.target.value as Status },
          }).catch(() => ({ ok: false as const, error: null }));
          setSaving(false);
          if (!result.ok) {
            const message = "error" in result && result.error instanceof Error ? result.error.message : null;
            setError(message ?? "保存できませんでした");
          }
        }}
      >
        {selectableStatuses(flow, status).map((value) => (
          <option key={value} value={value}>
            {STATUS_LABEL[value]}
          </option>
        ))}
      </select>
      {error && <span className="field-error">{error}</span>}
    </span>
  );
}

function BuyerModeSelect({ mode, campaignId }: { mode: "guest" | "required"; campaignId: string }) {
  const [value, setValue] = useState(mode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  return <label className="flow-select">申込方法
    <select value={value} disabled={saving} onChange={async (event) => {
      const next = event.target.value as "guest" | "required";
      setSaving(true); setError("");
      try {
        const response = await fetch(`/admin/buyers-settings?c=${encodeURIComponent(campaignId)}`, {
          method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ mode: next }),
        });
        if (!response.ok) throw new Error("保存できませんでした。");
        setValue(next);
      } catch { setError("保存できませんでした。"); }
      finally { setSaving(false); }
    }}>
      <option value="guest">ゲスト可</option><option value="required">会員必須</option>
    </select>{error && <span className="field-error">{error}</span>}
  </label>;
}

/** キャンペーンで使う状態の流れを選ぶ（使わない状態は一覧の選択肢から消える） */
function FlowSelect({ flow, campaignId }: { flow: Status[]; campaignId: string }) {
  const current =
    (Object.keys(DEFAULT_FLOWS) as (keyof typeof DEFAULT_FLOWS)[]).find(
      (id) => JSON.stringify(flow) === JSON.stringify(DEFAULT_FLOWS[id]),
    ) ?? "application";
  const [saving, setSaving] = useState(false);
  return (
    <label className="flow-select">
      状態の流れ
      <select
        value={current}
        disabled={saving}
        onChange={async (e) => {
          setSaving(true);
          const flowId = e.target.value as keyof typeof DEFAULT_FLOWS;
          await action(`/admin?flow&c=${encodeURIComponent(campaignId)}` as never, {
            params: {}, data: { flow: flowId },
          }).catch(() => null);
          setSaving(false);
        }}
      >
        {FLOW_CHOICES.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}
