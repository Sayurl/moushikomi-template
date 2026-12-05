import { Form, useForm } from "@void/react";
import { clientModules } from "../../src/composition.client.generated";
import { FormRenderer } from "../../src/form/FormRenderer";
import type { Props } from "./[id].server";
import "../style.css";

export default function CampaignFormPage({ campaign, notes, moduleConfig, fields, buyer }: Props) {
  const extras = clientModules.flatMap(module => module.extraFields ?? []);
  const initialValues = Object.fromEntries([...fields, ...extras.map(key => ({ key }))]
    .map(field => [field.key, ""])) as Record<string, string>;
  const actionPath = `/c/${encodeURIComponent(campaign.id)}` as never;
  const returnTo = encodeURIComponent(`/c/${campaign.id}`);
  const form = useForm(actionPath, initialValues as never, { throwOnError: false });
  const setExtra = (key: string, value: string) => (form.setData as (key: string, value: string) => void)(key, value);
  return <main className="page">
    <h1>{campaign.name}</h1>
    {campaign.status !== "open" ? <p className="notice">受付は終了しました</p> : <>
      <p className="lead">以下の項目を入力して送信してください。</p>
      {buyer && <section className="notice">{buyer.user
        ? <p>{buyer.user.name} でログイン中。<a href="/account">マイページ</a></p>
        : buyer.mode === "required"
          ? <p>この申込には会員登録が必要です。
            <a href={`/account/login?returnTo=${returnTo}`}>ログイン</a>または
            <a href={`/account/signup?returnTo=${returnTo}`}>新規登録</a>してください。</p>
          : <p><a href="/account/login">ログイン</a>すると申込履歴を確認できます。</p>}</section>}
      {notes.length > 0 && <ul className="notes">{notes.map(note => <li key={note}>{note}</li>)}</ul>}
      <Form form={form} className="app-form">
        <FormRenderer fields={fields} values={form.data as Record<string, string>}
          errors={form.errors as Record<string, string>} setValue={setExtra} />
        {clientModules.map(module => module.FormExtra ? <module.FormExtra key={module.id}
          config={moduleConfig[module.id]} setValue={setExtra} pending={form.pending} /> : null)}
        <button type="submit" disabled={form.pending}>{form.pending ? "送信中…" : "送信する"}</button>
      </Form>
    </>}
  </main>;
}
