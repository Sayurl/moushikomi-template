import { useEffect, useState } from "react";
import "../style.css";

export default function MagicLinkPage() {
  const [error, setError] = useState("");
  useEffect(() => setError(new URLSearchParams(location.search).get("error") ?? ""), []);
  return <main className="page staff-page">
    <h1>{error ? "ログインリンクを使えません" : "ログインしました"}</h1>
    {error ? <section className="notice">
      <p>{error === "TWO_FACTOR_REQUIRED"
        ? "このアカウントは2段階認証が有効です。"
          + "パスワードと確認コードでログインしてください。"
        : "リンクの期限が切れたか、すでに使用されています。"}</p>
      <a className="account-action" href="/account/login">もう一度送る</a>
    </section> : <p><a href="/account">マイページへ</a></p>}
  </main>;
}
