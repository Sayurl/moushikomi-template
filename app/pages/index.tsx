import { Form, useForm } from "@void/react";
import { clientModules } from "../src/composition.client.generated";
import { FormRenderer } from "../src/form/FormRenderer";
import type { Props } from "./index.server";
import "./style.css";

export default function ApplicationFormPage({ campaign, notes, moduleConfig, fields }: Props) {
  const extraFields = clientModules.flatMap(module => module.extraFields ?? []);
  const initialValues = Object.fromEntries([
    ...fields.map(field => [field.key, ""]),
    ...extraFields.map(key => [key, ""]),
  ]) as Record<string, string>;
  const form = useForm("/", initialValues as never, { throwOnError: false });
  const setExtra = (key: string, value: string) => (form.setData as (k: string, v: string) => void)(key, value);
  if (!campaign || campaign.status !== "open") {
    return (
      <main className="page">
        <h1>{campaign?.name ?? "申込フォーム"}</h1>
        <p className="notice">現在この申込は受け付けていません。</p>
      </main>
    );
  }

  return (
    <main className="page">
      <h1>{campaign.name}</h1>
      <p className="lead">以下の項目を入力して送信してください。</p>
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
