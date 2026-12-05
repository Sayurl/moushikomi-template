import { Form, useForm } from "@void/react";
import { clientModules } from "../src/composition.client.generated";
import { emptyValues, formFields } from "../src/form-definition";
import type { Props } from "./index.server";
import "./style.css";

/** 公開フォーム。項目は src/form-definition.ts の定義を固定レンダラーで描く（1カラム縦フロー） */
const initialValues = {
  ...emptyValues,
  ...Object.fromEntries(clientModules.flatMap((m) => m.extraFields ?? []).map((k) => [k, ""])),
} as typeof emptyValues;

export default function ApplicationFormPage({ campaign, notes, moduleConfig }: Props) {
  const form = useForm("/", initialValues, { throwOnError: false });
  // モジュールの追加項目は型の外にあるので、文字列キーで入れる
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
      {notes.length > 0 && (
        <ul className="notes">
          {notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      )}
      <Form form={form} className="app-form">
        {formFields.map((field) => {
          const id = `field-${field.name}`;
          const error = form.errors[field.name];
          const common = {
            id,
            name: field.name,
            value: form.data[field.name],
            required: field.required,
            maxLength: field.maxLength,
            "aria-invalid": error ? true : undefined,
            "aria-describedby": error ? `${id}-error` : undefined,
          };
          return (
            <div className="field" key={field.name}>
              <label htmlFor={id}>
                {field.label}
                {field.required && <span className="required">必須</span>}
              </label>
              {field.type === "textarea" ? (
                <textarea {...common} rows={5} onChange={(e) => form.setData(field.name, e.target.value)} />
              ) : (
                <input
                  {...common}
                  type={field.type}
                  autoComplete={field.autoComplete}
                  onChange={(e) => form.setData(field.name, e.target.value)}
                />
              )}
              {error && (
                <p className="field-error" id={`${id}-error`}>
                  {error}
                </p>
              )}
            </div>
          );
        })}
        {clientModules.map((m) =>
          m.FormExtra ? <m.FormExtra key={m.id} config={moduleConfig[m.id]} setValue={setExtra} pending={form.pending} /> : null,
        )}
        <button type="submit" disabled={form.pending}>
          {form.pending ? "送信中…" : "送信する"}
        </button>
      </Form>
    </main>
  );
}
