import { z } from "zod";

export type FieldType =
  | "text"
  | "textarea"
  | "email"
  | "tel"
  | "number"
  | "date"
  | "postal_code"
  | "select"
  | "radio"
  | "checkbox";

export interface FormField {
  key: string;
  label: string;
  type: FieldType;
  required: boolean;
  help?: string;
  maxLength?: number;
  options?: string[];
  width: "full" | "half";
  role?: FieldRole;
}

export type FieldRole =
  | "recipient_name"
  | "recipient_kana"
  | "postal_code"
  | "address1"
  | "address2"
  | "phone";

export const FIELD_ROLE_LABEL: Record<FieldRole, string> = {
  recipient_name: "お届け先の氏名",
  recipient_kana: "氏名のフリガナ",
  postal_code: "郵便番号",
  address1: "住所（都道府県・市区町村・番地）",
  address2: "建物名・部屋番号",
  phone: "電話番号",
};

export const DEFAULT_FIELDS: FormField[] = [
  {
    key: "name",
    label: "氏名",
    type: "text",
    required: true,
    maxLength: 100,
    width: "full",
  },
  {
    key: "email",
    label: "メールアドレス",
    type: "email",
    required: true,
    width: "full",
  },
  {
    key: "message",
    label: "申込内容",
    type: "textarea",
    required: true,
    maxLength: 2000,
    width: "full",
  },
];

const allowedTypes: FieldType[] = [
  "text",
  "textarea",
  "email",
  "tel",
  "number",
  "date",
  "postal_code",
  "select",
  "radio",
  "checkbox",
];

const halfWidthTypes: FieldType[] = [
  "text",
  "tel",
  "number",
  "date",
  "postal_code",
  "select",
];

type ValidationResult = { ok: true } | { ok: false; errors: string[] };

export function validateFields(fields: unknown): ValidationResult {
  if (!Array.isArray(fields) || fields.length < 1 || fields.length > 40) {
    return { ok: false, errors: ["項目数は1〜40個にしてください。"] };
  }

  const errors: string[] = [];
  const keys = new Set<string>();
  fields.forEach((field, index) => validateField(field, index, keys, errors));
  validateRoles(fields as Partial<FormField>[], errors);
  validateEmailField(fields, errors);
  validateHalfWidthGroups(fields, errors);

  return errors.length > 0 ? { ok: false, errors } : { ok: true };
}

function validateRoles(fields: Partial<FormField>[], errors: string[]) {
  const roles = new Set<string>();
  for (const [index, field] of fields.entries()) {
    if (field.role === undefined) continue;
    if (!(field.role in FIELD_ROLE_LABEL)) {
      errors.push(`${index + 1}番目の配送での役割が正しくありません。`);
      continue;
    }
    if (roles.has(field.role)) {
      errors.push(`配送での役割「${FIELD_ROLE_LABEL[field.role as FieldRole]}」は1つだけ設定できます。`);
    }
    roles.add(field.role);
    const valid = field.role === "postal_code"
      ? field.type === "postal_code" || field.type === "text"
      : field.role === "phone"
        ? field.type === "tel" || field.type === "text"
        : field.type === "text";
    if (!valid) {
      errors.push(`${index + 1}番目の項目の型は、配送での役割に合っていません。`);
    }
  }
}

function validateField(raw: unknown, index: number, keys: Set<string>, errors: string[]) {
  const number = index + 1;
  if (!raw || typeof raw !== "object") {
    errors.push(`${number}番目の項目が正しくありません。`);
    return;
  }

  const field = raw as Partial<FormField>;
  validateKey(field.key, number, keys, errors);
  validateLabel(field.label, number, errors);
  validateType(field.type, number, errors);
  validateRequired(field.required, number, errors);
  validateHelp(field.help, number, errors);
  validateMaxLength(field, number, errors);
  validateOptions(field, number, errors);
  validateWidth(field, number, errors);
}

function validateKey(key: unknown, number: number, keys: Set<string>, errors: string[]) {
  if (typeof key !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(key)) {
    errors.push(
      `${number}番目の項目キーは英小文字で始まり、`
        + "英小文字・数字・_の1〜32文字にしてください。",
    );
  } else if (keys.has(key)) {
    errors.push(`項目キー「${key}」が重複しています。`);
  } else {
    keys.add(key);
  }
}

function validateLabel(label: unknown, number: number, errors: string[]) {
  if (typeof label !== "string" || label.length < 1 || label.length > 60) {
    errors.push(`${number}番目のラベルは1〜60文字にしてください。`);
  }
}

function validateType(type: unknown, number: number, errors: string[]) {
  if (!allowedTypes.includes(type as FieldType)) {
    errors.push(`${number}番目の項目の型が正しくありません。`);
  }
}

function validateRequired(required: unknown, number: number, errors: string[]) {
  if (typeof required !== "boolean") {
    errors.push(`${number}番目の必須設定が正しくありません。`);
  }
}

function validateHelp(help: unknown, number: number, errors: string[]) {
  if (help !== undefined && (typeof help !== "string" || help.length > 200)) {
    errors.push(`${number}番目の説明は200文字以内にしてください。`);
  }
}

function validateMaxLength(field: Partial<FormField>, number: number, errors: string[]) {
  if (field.maxLength === undefined) return;

  const allowed = field.type === "text" || field.type === "textarea";
  const validValue = Number.isInteger(field.maxLength)
    && field.maxLength >= 1
    && field.maxLength <= 5000;
  if (!allowed || !validValue) {
    errors.push(`${number}番目の最大文字数が正しくありません。`);
  }
}

function validateOptions(field: Partial<FormField>, number: number, errors: string[]) {
  const allowsOptions = field.type === "select" || field.type === "radio";
  if (field.options !== undefined && !allowsOptions) {
    errors.push(`${number}番目の型では選択肢を設定できません。`);
    return;
  }
  if (!allowsOptions) return;

  const options = field.options;
  if (!Array.isArray(options) || options.length < 1 || options.length > 30) {
    errors.push(`${number}番目の選択肢は重複のない1〜30個（各1〜40文字）にしてください。`);
    return;
  }

  const validOptions = options.every(option => {
    return typeof option === "string" && option.length >= 1 && option.length <= 40;
  });
  const uniqueOptions = new Set(options).size === options.length;
  if (!validOptions || !uniqueOptions) {
    errors.push(`${number}番目の選択肢は重複のない1〜30個（各1〜40文字）にしてください。`);
  }
}

function validateWidth(field: Partial<FormField>, number: number, errors: string[]) {
  if (field.width !== "full" && field.width !== "half") {
    errors.push(`${number}番目の幅が正しくありません。`);
  }
  if (field.width === "half" && !halfWidthTypes.includes(field.type as FieldType)) {
    errors.push(`${number}番目の型では半分幅を使えません。`);
  }
}

function validateEmailField(fields: Partial<FormField>[], errors: string[]) {
  const emailFields = fields.filter(field => field?.type === "email");
  const email = emailFields[0];
  if (emailFields.length !== 1 || email?.key !== "email" || email.required !== true) {
    errors.push(
      "メールアドレスの項目は key を email、必須にして1つだけ設定してください。",
    );
  }
}

function validateHalfWidthGroups(fields: Partial<FormField>[], errors: string[]) {
  for (let start = 0; start < fields.length;) {
    if (fields[start]?.width !== "half") {
      start++;
      continue;
    }

    let end = start;
    while (end < fields.length && fields[end]?.width === "half") end++;
    if ((end - start) % 2 !== 0) {
      errors.push(`${end}番目の半分幅項目は、隣の半分幅項目と2つで組にしてください。`);
    }
    start = end;
  }
}

export function buildSchema(fields: FormField[]) {
  const shape = Object.fromEntries(fields.map(field => [field.key, fieldSchema(field)]));
  return z.looseObject(shape);
}

function fieldSchema(field: FormField) {
  const max = getFieldMaxLength(field);
  let schema: z.ZodType<string> = z.string().trim().max(
    max,
    `${field.label}は${max}文字以内で入力してください`,
  );

  if (field.required) {
    schema = schema.refine(value => value.length > 0, `${field.label}を入力してください`);
  }
  if (field.type === "email") {
    schema = schema.pipe(z.email(`${field.label}の形式が正しくありません`));
  }
  if (field.type === "number") {
    schema = schema.refine(isNumberValue, `${field.label}は数字で入力してください`);
  }
  if (field.type === "date") {
    schema = schema.refine(isDateValue, `${field.label}の日付が正しくありません`);
  }
  if (field.type === "select" || field.type === "radio") {
    schema = schema.refine(
      value => isAllowedOption(value, field.options),
      `${field.label}から選択してください`,
    );
  }
  if (field.type === "checkbox") {
    schema = schema.refine(isCheckboxValue, `${field.label}の値が正しくありません`);
  }

  return schema;
}

function getFieldMaxLength(field: FormField): number {
  if (field.maxLength !== undefined) return field.maxLength;
  if (field.type === "textarea") return 2000;
  if (field.type === "email") return 254;
  return 100;
}

function isNumberValue(value: string): boolean {
  return value === "" || /^-?(?:\d+\.?\d*|\.\d+)$/.test(value);
}

function isDateValue(value: string): boolean {
  if (value === "") return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) return false;
  return new Date(value).toISOString().slice(0, 10) === value;
}

function isAllowedOption(value: string, options?: string[]): boolean {
  return value === "" || options?.includes(value) === true;
}

function isCheckboxValue(value: string): boolean {
  return value === "" || value === "はい";
}
