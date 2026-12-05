import type { Props } from "./index.server";
import { STATUS_LABEL, type Status } from "../../src/status/flow";
import { toJst } from "../../src/admin/csv";
import { useState } from "react";
import "../style.css";

export default function AccountPage({ user, applications }: Props) {
  const [confirm, setConfirm] = useState(false);
  if (!user) return <main className="page">
    <h1>マイページ</h1><p>ログインしてください。</p><a href="/account/login">ログイン</a>
  </main>;
  return <main className="page staff-page">
    <h1>マイページ</h1>
    <p>{user.name} でログイン中</p>
    <button type="button" className="text-button" onClick={async () => {
      await fetch("/api/auth/sign-out", { method: "POST", credentials: "same-origin" });
      location.assign("/");
    }}>ログアウト</button>
    <p><a href="/">申込フォームへ</a>　<a href="/account/security">2段階認証</a></p>
    {!user.twoFactorEnabled && <p className="notice">
      アカウントを守るため、2段階認証の設定をおすすめします。
    </p>}
    <h2>申込履歴</h2>
    {applications.length === 0 ? <p className="notice">申込履歴はありません。</p> : <ul>
      {applications.map((application, i) => <li key={`${application.receiptCode}-${i}`}>
        {application.receiptCode}・{application.campaignName}・{toJst(application.createdAt)}・
        {STATUS_LABEL[application.status as Status] ?? application.status}
      </li>)}
    </ul>}
    <button type="button" className="text-button" onClick={() => setConfirm(true)}>
      アカウントを削除
    </button>
    {confirm && <div role="dialog" aria-modal="true" className="notice">
      <p>
        アカウント、ログイン状態、申込履歴との結びつきが削除されます。
        申込そのものは店舗のデータとして残ります。
      </p>
      <button type="button" onClick={async () => {
        const response = await fetch("/account/delete", { method: "POST", credentials: "same-origin" });
        if (response.ok) location.assign("/");
      }}>削除する</button>
      <button type="button" className="text-button" onClick={() => setConfirm(false)}>戻る</button>
    </div>}
  </main>;
}
