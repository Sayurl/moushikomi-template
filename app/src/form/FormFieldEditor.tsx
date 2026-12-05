import type { FormField, FieldType } from "./fields";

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
        項目キー
        <input
          value={field.key}
          disabled={isEmail}
          onChange={event => onChange(index, { key: event.target.value })}
        />
      </label>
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
          {fieldTypes.map(type => <option key={type} value={type}>{type}</option>)}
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
          <option value="full">全幅</option>
          <option value="half">半分幅</option>
        </select>
      </label>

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
