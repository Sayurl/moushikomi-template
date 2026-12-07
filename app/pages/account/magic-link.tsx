import { useEffect, useState } from "react";
import "../style.css";

export default function MagicLinkPage() {
  const [error, setError] = useState(false);
  useEffect(() => setError(new URLSearchParams(location.search).has("error")), []);
  return <main className="page staff-page">
    <h1>{error ? "ログインリンクを使えません" : "ログインしました"}</h1>
    {error ? <section className="notice">
      <p>リンクの期限が切れたか、すでに使用されています。</p>
      <a className="account-action" href="/account/login">もう一度送る</a>
    </section> : <p><a href="/account">マイページへ</a></p>}
  </main>;
}
