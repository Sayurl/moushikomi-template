import { FormRenderer } from "../../../src/form/FormRenderer";
import type { Props } from "./preview.server";
import "../../style.css";

export default function FormPreview({ fields, checkMode }: Props) {
  const values = Object.fromEntries(fields.map(field => [
    field.key,
    checkMode ? longValue(field.type) : "",
  ]));
  const errors = Object.fromEntries(fields.map(field => [
    field.key,
    checkMode ? checkError(field.label) : "",
  ]));

  return (
    <main className="page" data-preview-ready="true">
      <h1>フォームプレビュー</h1>
      <p className="lead">以下の項目を入力して送信してください。</p>
      <form className="app-form" onSubmit={event => event.preventDefault()}>
        <FormRenderer
          fields={fields}
          values={values}
          errors={errors}
          setValue={() => undefined}
          checkMode={checkMode}
        />
        <button type="submit">送信する</button>
      </form>
    </main>
  );
}

function longValue(type: string): string {
  if (type === "email") return `${"a".repeat(45)}@example.com`;
  if (type === "number") return "99999999999999999999";
  if (type === "date") return "9999-12-31";
  if (type === "checkbox") return "はい";
  if (type === "select" || type === "radio") return "あ".repeat(40);
  if (type === "tel" || type === "postal_code") return "99999999999999999999";
  return "あ".repeat(60);
}

function checkError(label: string): string {
  return `${label}の入力内容を確認してください。`
    + "入力した内容が正しいか、もう一度確認してから送信してください。";
}
