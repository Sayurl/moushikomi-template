import { useRef, useState } from "react";
import { FormFieldEditor } from "../../src/form/FormFieldEditor";
import { validateFields, type FormField } from "../../src/form/fields";
import { checkFormLayout, type LayoutVariant } from "../../src/form/layout-check";
import type { Props } from "./form.server";
import { FormPreviewGrid } from "./FormPreviewGrid";
import "../style.css";

const PREVIEW_WIDTHS = [375, 1280] as const;
const PREVIEW_THEMES = ["light", "dark"] as const;
const BLANK_FIELD: FormField = {
  key: "field",
  label: "項目名",
  type: "text",
  required: false,
  width: "full",
};

interface EditableField {
  id: string;
  field: FormField;
}

export default function FormEditor({ fields: initialFields, campaignId }: Props) {
  const campaignQuery = `?c=${encodeURIComponent(campaignId)}`;
  const nextFieldId = useRef(initialFields.length);
  const [fieldRows, setFieldRows] = useState<EditableField[]>(() => {
    return initialFields.map((field, index) => ({
      id: `field-row-${index}`,
      field,
    }));
  });
  const fields = fieldRows.map(row => row.field);
  const [errors, setErrors] = useState<string[]>([]);
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [hash, setHash] = useState("");
  const [checked, setChecked] = useState<LayoutVariant[]>([]);
  const [publishing, setPublishing] = useState(false);

  function updateField(index: number, patch: Partial<FormField>) {
    setFieldRows(current => current.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      return { ...row, field: { ...row.field, ...patch } };
    }));
    setChecked([]);
    setMessage("");
  }

  function moveField(index: number, offset: -1 | 1) {
    setFieldRows(current => {
      const next = [...current];
      [next[index], next[index + offset]] = [next[index + offset], next[index]];
      return next;
    });
    setChecked([]);
  }

  function removeField(index: number) {
    setFieldRows(current => current.filter((_, rowIndex) => rowIndex !== index));
    setChecked([]);
  }

  function addField() {
    const usedKeys = new Set(fields.map(field => field.key));
    let key = "field";
    let suffix = 2;
    while (usedKeys.has(key)) key = `field_${suffix++}`;

    const id = `field-row-${nextFieldId.current++}`;
    setFieldRows(current => [...current, { id, field: { ...BLANK_FIELD, key } }]);
    setChecked([]);
  }

  async function saveDraft(): Promise<string | null> {
    const validation = validateFields(fields);
    if (!validation.ok) {
      setErrors(validation.errors);
      setMessage("項目を確認してください。");
      return null;
    }

    setErrors([]);
    setSaving(true);
    try {
      const response = await fetch(`/admin/form${campaignQuery}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "save", fields }),
      });
      const data = await response.json() as SaveResponse;
      if (!response.ok) {
        setErrors(data.errors ?? [data.error ?? "下書きを保存できませんでした。"]);
        setMessage("下書きを保存できませんでした。");
        return null;
      }
      if (!data.hash) {
        setMessage("下書きの保存結果が正しくありません。");
        return null;
      }

      setHash(data.hash);
      setMessage("下書きを保存しました。");
      return data.hash;
    } catch {
      setMessage("下書きを保存できませんでした。");
      return null;
    } finally {
      setSaving(false);
    }
  }

  async function runDisplayCheck() {
    const savedHash = await saveDraft();
    if (!savedHash) return;

    const variants = await checkPreviewFrames();
    setChecked(variants);
    await saveCheckResult(savedHash, variants);
  }

  async function checkPreviewFrames(): Promise<LayoutVariant[]> {
    const variants: LayoutVariant[] = [];
    for (const width of PREVIEW_WIDTHS) {
      for (const theme of PREVIEW_THEMES) {
        variants.push(await checkPreviewFrame(width, theme));
      }
    }
    return variants;
  }

  async function checkPreviewFrame(
    width: number,
    theme: "light" | "dark",
  ): Promise<LayoutVariant> {
    try {
      const frame = getPreviewFrame(width, theme);
      await reloadPreviewFrame(frame, width, theme);

      const win = frame.contentWindow;
      const doc = frame.contentDocument;
      if (!win || !doc || !doc.querySelector("[data-preview-ready='true']")) {
        throw new Error("プレビューを読み込めませんでした。");
      }
      return checkFormLayout(doc, win, width, theme);
    } catch (error) {
      return {
        width,
        theme,
        ok: false,
        problems: [getErrorMessage(error)],
      };
    }
  }

  async function saveCheckResult(savedHash: string, variants: LayoutVariant[]) {
    const result = {
      hash: savedHash,
      checkedAt: new Date().toISOString(),
      variants,
    };
    const response = await fetch(`/admin/form${campaignQuery}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ operation: "check", result }),
    });

    if (!response.ok) {
      const data = await response.json() as ErrorResponse;
      setMessage(data.error ?? "表示チェック結果を保存できませんでした。");
      return;
    }

    const allPassed = variants.every(variant => variant.ok);
    setMessage(allPassed
      ? "表示チェックに合格しました。"
      : "表示チェックで問題が見つかりました。");
  }

  async function publishDraft() {
    setPublishing(true);
    try {
      const response = await fetch(`/admin/form${campaignQuery}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "publish" }),
      });
      const data = await response.json() as ErrorResponse;
      setMessage(response.ok
        ? "フォームを公開しました。"
        : data.error ?? "公開できませんでした。");
      if (response.ok) location.reload();
    } catch {
      setMessage("公開できませんでした。");
    } finally {
      setPublishing(false);
    }
  }

  const canPublish = checked.length === 4
    && checked.every(variant => variant.ok)
    && !publishing;

  return (
    <main className="page page-wide form-editor">
      <p><a href={`/admin${campaignQuery}`}>申込一覧へ戻る</a></p>
      <h1>フォームの項目を編集</h1>
      <p className="lead">
        項目を編集して保存し、4つのプレビューで表示チェックを行ってから
        公開してください。
      </p>

      <section aria-label="フォーム項目" className="editor-fields">
        {fieldRows.map((row, index) => (
          <FormFieldEditor
            key={row.id}
            field={row.field}
            index={index}
            count={fields.length}
            errors={getFieldErrors(errors, row.field, index)}
            onChange={updateField}
            onMove={moveField}
            onRemove={removeField}
          />
        ))}
      </section>
      <GlobalErrors errors={getGlobalErrors(errors)} />

      <div className="editor-controls">
        <button type="button" onClick={addField}>項目を追加</button>
        <button type="button" onClick={saveDraft} disabled={saving}>
          {saving ? "保存中…" : "下書きを保存"}
        </button>
        <button type="button" onClick={runDisplayCheck} disabled={saving}>
          表示チェック
        </button>
        <button type="button" onClick={publishDraft} disabled={!canPublish}>
          {publishing ? "公開中…" : "公開する"}
        </button>
      </div>

      {message && <p role="status" className="notice">{message}</p>}
      <h2>プレビュー</h2>
      <FormPreviewGrid hash={hash} checked={checked} campaignId={campaignId} />
    </main>
  );
}

interface SaveResponse extends ErrorResponse {
  hash?: string;
  errors?: string[];
}

interface ErrorResponse {
  error?: string;
}

function getFieldErrors(errors: string[], field: FormField, index: number): string[] {
  return errors.filter(error => {
    return error.includes(`${index + 1}番目`)
      || error.includes(field.key)
      || (field.key === "email" && error.includes("メールアドレス"));
  });
}

function getGlobalErrors(errors: string[]): string[] {
  return errors.filter(error => !/^\d+番目/.test(error));
}

function GlobalErrors({ errors }: { errors: string[] }) {
  return errors.map((error, index) => (
    <p className="field-error" key={index}>{error}</p>
  ));
}

function getPreviewFrame(width: number, theme: "light" | "dark"): HTMLIFrameElement {
  const selector = `iframe[data-width="${width}"][data-theme="${theme}"]`;
  const frame = document.querySelector<HTMLIFrameElement>(selector);
  if (!frame) throw new Error("プレビューを読み込めませんでした。");
  return frame;
}

function reloadPreviewFrame(
  frame: HTMLIFrameElement,
  width: number,
  theme: "light" | "dark",
): Promise<void> {
  const campaignId = new URL(window.location.href).searchParams.get("c") ?? "default";
  const query = new URLSearchParams({ theme, width: String(width), check: "1", c: campaignId, t: String(Date.now()) });
  const src = `/admin/form/preview?${query}`;

  return new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => {
      reject(new Error("プレビューの読み込みがタイムアウトしました。"));
    }, 10000);
    frame.addEventListener("load", () => {
      window.clearTimeout(timeout);
      resolve();
    }, { once: true });
    frame.src = src;
  });
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "プレビューを確認できませんでした。";
}
