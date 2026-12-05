import type { Props } from "./campaigns.server";
import "../style.css";

export default function CampaignsPage({ campaigns, paymentEnabled, selectedId }: Props) {
  const query = `?c=${encodeURIComponent(selectedId)}`;
  return <main className="page">
    <h1>キャンペーン管理</h1>
    <p><a href={`/admin${query}`}>申込一覧へ戻る</a></p>
    <h2>新しいキャンペーンを作る</h2>
    <p>選んだキャンペーンの公開済みフォームと設定を複製します。</p>
    <p>申込や発行済み書類は複製しません。</p>
    <form className="campaign-form" method="post" action={`/admin/campaigns${query}`}>
      <input type="hidden" name="operation" value="create" />
      <label>名前<input name="name" required maxLength={100} /></label>
      <label>URL ID（任意）<input name="id" minLength={3} maxLength={32} pattern="[a-z0-9-]{3,32}" /></label>
      <label>写し元<select name="sourceId" required defaultValue={selectedId}>
        {campaigns.map(campaign => <option key={campaign.id} value={campaign.id}>
          {campaign.name}（{campaign.id}）
        </option>)}
      </select></label>
      <button type="submit">設定を写して作成</button>
    </form>
    <h2>キャンペーン</h2>
    <ul>{campaigns.map(campaign => <li key={campaign.id}>
      <h3><a href={`/admin?c=${encodeURIComponent(campaign.id)}`}>{campaign.name}</a></h3>
      <p>{campaign.id} ・{campaign.status === "open" ? "受付中" : "締切"}</p>
      <form className="campaign-form" method="post"
        action={`/admin/campaigns?c=${encodeURIComponent(campaign.id)}`}>
        <input type="hidden" name="operation" value="update" />
        <input type="hidden" name="id" value={campaign.id} />
        <label>名前<input name="name" required maxLength={100} defaultValue={campaign.name} /></label>
        <label>受付状態<select name="status" defaultValue={campaign.status}>
          <option value="open">受付中</option><option value="closed">締切</option>
        </select></label>
        {paymentEnabled && <label>代金（円）<input name="priceYen" type="number" min={1}
          max={100000000} defaultValue={campaign.priceYen ?? ""} required /></label>}
        <button type="submit">変更を保存</button>
      </form>
    </li>)}</ul>
  </main>;
}
