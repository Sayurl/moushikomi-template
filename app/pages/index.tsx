import { Form, useForm } from "@void/react";
import { clientModules } from "../src/composition.client.generated";
import { FormRenderer } from "../src/form/FormRenderer";
import type { Props } from "./index.server";
import "./style.css";

export default function ApplicationFormPage({ campaign, openCampaigns, notes, moduleConfig, fields, buyer }: Props) {
  const extraFields = clientModules.flatMap(module => module.extraFields ?? []);
  const initialValues = Object.fromEntries([
    ...fields.map(field => [field.key, ""]),
    ...extraFields.map(key => [key, ""]),
  ]) as Record<string, string>;
  const form = useForm("/", initialValues as never, { throwOnError: false });
  const setExtra = (key: string, value: string) => (form.setData as (k: string, v: string) => void)(key, value);
  if (!campaign) {
    return (
      <main className="page">
        <h1>申込</h1>
        {openCampaigns.length > 1
          ? <ul>{openCampaigns.map(item => <li key={item.id}>
            <a href={`/c/${encodeURIComponent(item.id)}`}>{item.name}</a>
          </li>)}</ul>
          : <p className="notice">現在受け付けているものはありません。</p>}
      </main>
    );
  }

  return (
    <main className="page">
      <h1>{campaign.name}</h1>
      <p className="lead">以下の項目を入力して送信してください。</p>
      {buyer && <section className="notice">
        {buyer.user
          ? <p>{buyer.user.name} でログイン中。<a href="/account">マイページ</a></p>
          : buyer.mode === "required"
            ? <p>この申込には会員登録が必要です。
              <a href={`/account/login?returnTo=${encodeURIComponent("/")}`}>ログイン</a>または
              <a href={`/account/signup?returnTo=${encodeURIComponent("/")}`}>新規登録</a>してください。</p>
            : <p><a href="/account/login">ログイン</a>すると申込履歴を確認できます。
              <a href="/account/signup">新規登録</a></p>}
      </section>}
      {notes.length > 0 && <ul className="notes">{notes.map(note => <li key={note}>{note}</li>)}</ul>}
      <Form form={form} className="app-form">
        <FormRenderer
          fields={fields}
          values={form.data as Record<string, string>}
          errors={form.errors as Record<string, string>}
          setValue={setExtra}
        />
        {clientModules.map(module => (
          module.FormExtra ? (
            <module.FormExtra
              key={module.id}
              config={moduleConfig[module.id]}
              setValue={setExtra}
              pending={form.pending}
            />
          ) : null
        ))}
        <button type="submit" disabled={form.pending}>
          {form.pending ? "送信中…" : "送信する"}
        </button>
      </Form>
    </main>
  );
}
