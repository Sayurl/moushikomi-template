import { FIELD_ROLE_LABEL, type FormField, type FieldRole, type FieldType } from "./fields";

/** 型の表示名（店主向け） */
const FIELD_TYPE_LABEL: Record<FieldType, string> = {
  text: "1行の文字",
  textarea: "複数行の文字",
  email: "メールアドレス",
  tel: "電話番号",
  number: "数字",
  date: "日付",
  postal_code: "郵便番号",
  select: "選択（プルダウン）",
  radio: "選択（ボタン）",
  checkbox: "チェック（はい）",
};

const fieldTypes: FieldType[] = [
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

interface Props {
  field: FormField;
  index: number;
  count: number;
  errors: string[];
  onChange: (index: number, patch: Partial<FormField>) => void;
  onMove: (index: number, offset: -1 | 1) => void;
  onRemove: (index: number) => void;
}

export function FormFieldEditor({
  field,
  index,
  count,
  errors,
  onChange,
  onMove,
  onRemove,
}: Props) {
  const isEmail = field.type === "email";

  return (
    <article className="editor-field">
      <header>
        <strong>{index + 1}. {field.label || "項目"}</strong>
        <div className="editor-controls">
          <button
            type="button"
            onClick={() => onMove(index, -1)}
            disabled={index === 0}
          >
            上へ
          </button>
          <button
            type="button"
            onClick={() => onMove(index, 1)}
            disabled={index === count - 1}
          >
            下へ
          </button>
          <button type="button" onClick={() => onRemove(index)} disabled={isEmail}>
            削除
          </button>
        </div>
      </header>

      <label>
        ラベル
        <input
          value={field.label}
          maxLength={60}
          onChange={event => onChange(index, { label: event.target.value })}
        />
      </label>
      <label>
        型
        <select
          value={field.type}
          disabled={isEmail}
          onChange={event => changeFieldType(event.target.value, field, index, onChange)}
        >
          {fieldTypes.map(type => (
            <option key={type} value={type}>
              {FIELD_TYPE_LABEL[type]}
            </option>
          ))}
        </select>
      </label>
      <label className="editor-check">
        <input
          type="checkbox"
          checked={field.required}
          onChange={event => onChange(index, { required: event.target.checked })}
        />
        必須
      </label>
      <label>
        説明
        <textarea
          value={field.help ?? ""}
          maxLength={200}
          onChange={event => onChange(index, { help: event.target.value || undefined })}
        />
      </label>

      {supportsMaxLength(field.type) && (
        <MaxLengthEditor field={field} index={index} onChange={onChange} />
      )}
      {supportsOptions(field.type) && (
        <OptionsEditor field={field} index={index} onChange={onChange} />
      )}
      <label>
        幅
        <select
          value={field.width}
          onChange={event => onChange(index, {
            width: event.target.value as FormField["width"],
          })}
        >
          <option value="full">1行に1つ</option>
          <option value="half">2つ並べる（次の項目と組）</option>
        </select>
      </label>
      <details className="field-advanced">
        <summary>詳しい設定</summary>
        <label>
          項目キー（集計や CSV の内部名。英小文字・数字・_ で始まりは英字）
          <input
            value={field.key}
            disabled={isEmail}
            onChange={event => onChange(index, { key: event.target.value })}
          />
        </label>
        <label>
          配送での役割
          <select
            value={field.role ?? ""}
            onChange={event => onChange(index, {
              role: (event.target.value || undefined) as FieldRole | undefined,
            })}
          >
            <option value="">なし</option>
            {Object.entries(FIELD_ROLE_LABEL).map(([role, label]) => (
              <option key={role} value={role}>{label}</option>
            ))}
          </select>
        </label>
      </details>

      {errors.map((error, errorIndex) => (
        <p className="field-error" key={errorIndex}>{error}</p>
      ))}
    </article>
  );
}

function changeFieldType(
  value: string,
  field: FormField,
  index: number,
  onChange: Props["onChange"],
) {
  const type = value as FieldType;
  onChange(index, {
    type,
    options: supportsOptions(type) ? field.options ?? ["選択肢1"] : undefined,
    maxLength: supportsMaxLength(type) ? field.maxLength : undefined,
    width: requiresFullWidth(type) ? "full" : field.width,
  });
}

function supportsMaxLength(type: FieldType): boolean {
  return type === "text" || type === "textarea";
}

function supportsOptions(type: FieldType): boolean {
  return type === "select" || type === "radio";
}

function requiresFullWidth(type: FieldType): boolean {
  return type === "checkbox" || type === "radio";
}

function MaxLengthEditor({ field, index, onChange }: Pick<Props, "field" | "index" | "onChange">) {
  const fallback = field.type === "textarea" ? 2000 : 100;

  return (
    <label>
      最大文字数
      <input
        type="number"
        min={1}
        max={5000}
        value={field.maxLength ?? fallback}
        onChange={event => onChange(index, { maxLength: Number(event.target.value) })}
      />
    </label>
  );
}

function OptionsEditor({ field, index, onChange }: Pick<Props, "field" | "index" | "onChange">) {
  const options = field.options ?? [];

  return (
    <label>
      選択肢（1行に1つ）
      <textarea
        value={options.join("\n")}
        onChange={event => onChange(index, { options: event.target.value.split("\n") })}
      />
    </label>
  );
}
