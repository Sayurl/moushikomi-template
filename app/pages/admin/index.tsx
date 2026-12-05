import { toJst } from "../../src/admin/csv";
import { formFields } from "../../src/form-definition";
import type { Props } from "./index.server";
import "../style.css";

const STATUS_LABEL = { received: "受付", confirmed: "確認", accepted: "確定" } as const;

/** 管理画面：申込一覧。1申込 = 1行。狭い画面では行がカード状に縦積みになる */
export default function AdminListPage({ campaign, notes, applications }: Props) {
  const payloadFields = formFields.filter((f) => f.type !== "email");

  return (
    <main className="page page-wide">
      <h1>申込一覧</h1>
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
        <a className="button-link" href="/admin/export" download>
          CSV で書き出す
        </a>
      </p>
      {applications.length === 0 ? (
        <p className="notice">まだ申込はありません。</p>
      ) : (
        <table className="app-table">
          <thead>
            <tr>
              <th scope="col">受付番号</th>
              <th scope="col">受付日時</th>
              <th scope="col">状態</th>
              <th scope="col">メールアドレス</th>
              {payloadFields.map((f) => (
                <th scope="col" key={f.name}>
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
                <td data-label="状態">{STATUS_LABEL[a.status]}</td>
                <td data-label="メールアドレス">{a.email}</td>
                {payloadFields.map((f) => (
                  <td data-label={f.label} key={f.name} className="cell-text">
                    {a.payload[f.name] ?? ""}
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
