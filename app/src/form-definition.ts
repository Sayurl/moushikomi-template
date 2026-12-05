import { z } from "zod";

/**
 * 公開フォームの項目定義。項目はコードで定義する（管理画面からの編集は v1 以降）。
 * 描画は固定レンダラー（pages/index.tsx）が行い、検証はここから組み立てたスキーマで行う。
 *
 * - `email` 型の項目は1つだけ置き、applications.email 列に保存する
 * - それ以外の項目は applications.payload（JSON）に保存する
 */
export const CAMPAIGN_ID = "default";

export const formFields = [
  { name: "name", label: "氏名", type: "text", required: true, maxLength: 100, autoComplete: "name" },
  { name: "email", label: "メールアドレス", type: "email", required: true, maxLength: 254, autoComplete: "email" },
  { name: "message", label: "申込内容", type: "textarea", required: true, maxLength: 2000 },
] as const;

export type FormField = (typeof formFields)[number];
export type FieldName = FormField["name"];
export type FormValues = Record<FieldName, string>;

function fieldSchema(field: FormField) {
  let s = z.string().trim().max(field.maxLength, `${field.label}は${field.maxLength}文字以内で入力してください`);
  if (field.required) s = s.min(1, `${field.label}を入力してください`);
  if (field.type === "email") return s.pipe(z.email(`${field.label}の形式が正しくありません`));
  return s;
}

// モジュールの追加項目（Turnstile のトークンなど）も通すため、未知のキーは捨てずに残す
export const formSchema = z.looseObject(
  Object.fromEntries(formFields.map((f) => [f.name, fieldSchema(f)])) as unknown as {
    [K in FieldName]: z.ZodType<string, string>;
  },
);

export const emptyValues = Object.fromEntries(formFields.map((f) => [f.name, ""])) as FormValues;

/** 検証済みの値を、DB の列（email）と payload に振り分ける */
export function splitForStorage(values: FormValues) {
  const { email, ...rest } = values;
  return { email, payload: rest as Record<string, string> };
}
