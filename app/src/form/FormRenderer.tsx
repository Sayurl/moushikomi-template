import type { ChangeEvent } from "react";
import type { FormField } from "./fields";

interface FormRendererProps {
  fields: FormField[];
  values: Record<string, string>;
  errors: Record<string, string>;
  setValue: (key: string, value: string) => void;
  checkMode?: boolean;
}

interface FieldInputProps {
  field: FormField;
  value: string;
  error?: string;
  setValue: (key: string, value: string) => void;
  checkMode: boolean;
}

export function FormRenderer({
  fields,
  values,
  errors,
  setValue,
  checkMode = false,
}: FormRendererProps) {
  return (
    <div className="form-fields">
      {fields.map(field => (
        <FormFieldRow
          key={field.key}
          field={field}
          value={values[field.key] ?? ""}
          error={errors[field.key]}
          setValue={setValue}
          checkMode={checkMode}
        />
      ))}
    </div>
  );
}

function FormFieldRow(props: FieldInputProps) {
  const { field, error } = props;
  const id = `field-${field.key}`;
  const className = field.width === "half" ? "field field-half" : "field";

  return (
    <div className={className} data-field-key={field.key}>
      <label htmlFor={id}>
        {field.label}
        {field.required && <span className="required">必須</span>}
      </label>
      {field.help && <p className="help">{field.help}</p>}
      <FieldInput {...props} id={id} />
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

function FieldInput(props: FieldInputProps & { id: string }) {
  const { field } = props;

  switch (field.type) {
    case "textarea":
      return <TextInput {...props} multiline />;
    case "select":
      return <SelectInput {...props} />;
    case "radio":
      return <ChoiceList {...props} />;
    case "checkbox":
      return <CheckboxInput {...props} />;
    default:
      return <TextInput {...props} />;
  }
}

function TextInput({ field, value, error, setValue, id, multiline = false }: FieldInputProps & {
  id: string;
  multiline?: boolean;
}) {
  const common = {
    id,
    name: field.key,
    required: field.required,
    value,
    "aria-invalid": error ? true : undefined,
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setValue(field.key, event.target.value);
    },
  };

  if (multiline) {
    return <textarea {...common} maxLength={field.maxLength ?? 2000} rows={5} />;
  }

  const inputType = field.type === "postal_code" ? "text" : field.type;
  const inputMode = field.type === "postal_code" ? "numeric" : undefined;
  const maxLength = getMaxLength(field);

  return <input {...common} type={inputType} inputMode={inputMode} maxLength={maxLength} />;
}

function SelectInput({ field, value, error, setValue, id, checkMode }: FieldInputProps & {
  id: string;
}) {
  const options = getOptions(field, checkMode);

  return (
    <select
      id={id}
      name={field.key}
      required={field.required}
      value={value}
      aria-invalid={error ? true : undefined}
      onChange={event => setValue(field.key, event.target.value)}
    >
      <option value="">選択してください</option>
      {options.map(option => <option key={option}>{option}</option>)}
    </select>
  );
}

function ChoiceList({ field, value, setValue, checkMode }: FieldInputProps) {
  const options = getOptions(field, checkMode);

  return (
    <div className="choice-list">
      {options.map(option => (
        <label className="choice" key={option}>
          <input
            type="radio"
            name={field.key}
            value={option}
            checked={value === option}
            onChange={event => setValue(field.key, event.target.value)}
          />
          {option}
        </label>
      ))}
    </div>
  );
}

function CheckboxInput({ field, value, setValue }: FieldInputProps) {
  return (
    <label className="choice">
      <input
        type="checkbox"
        name={field.key}
        checked={value === "はい"}
        onChange={event => setValue(field.key, event.target.checked ? "はい" : "")}
      />
      はい
    </label>
  );
}

function getMaxLength(field: FormField): number | undefined {
  if (field.type === "text") return field.maxLength ?? 100;
  if (field.type === "email") return 254;
  return undefined;
}

function getOptions(field: FormField, checkMode: boolean): string[] {
  const options = field.options ?? [];
  if (!checkMode) return options;
  return [...options, "あ".repeat(40)];
}
