/** 店舗の状態として預かってよいファイル（ワークスペースからの相対パス）。秘密値を含むものは入れない */
export const INSTANCE_STATE_PATH =
  /^(instance\.json|app\/void\.lock\.json|app\/db\/migrations\/[A-Za-z0-9_.-]+\.sql|app\/db\/migrations\/meta\/[A-Za-z0-9_.-]+\.json)$/;

/** 1ファイルと合計の上限（D1 の1行・1リクエストの上限より十分小さく） */
export const MAX_FILE_BYTES = 512 * 1024;
export const MAX_TOTAL_BYTES = 4 * 1024 * 1024;
export const MAX_FILES = 500;

export function validateStateFiles(files: unknown): { ok: true; files: Record<string, string> } | { ok: false; error: string } {
  if (typeof files !== "object" || files === null || Array.isArray(files)) return { ok: false, error: "files must be an object" };
  const entries = Object.entries(files as Record<string, unknown>);
  if (entries.length === 0 || entries.length > MAX_FILES) return { ok: false, error: "too many or no files" };
  if (!entries.some(([p]) => p === "instance.json")) return { ok: false, error: "instance.json is required" };
  let total = 0;
  const out: Record<string, string> = {};
  for (const [path, content] of entries) {
    if (!INSTANCE_STATE_PATH.test(path) || path.includes("..")) return { ok: false, error: `path not allowed: ${path}` };
    if (typeof content !== "string") return { ok: false, error: `content must be a string: ${path}` };
    const bytes = new TextEncoder().encode(content).length;
    if (bytes > MAX_FILE_BYTES) return { ok: false, error: `file too large: ${path}` };
    total += bytes;
    out[path] = content;
  }
  if (total > MAX_TOTAL_BYTES) return { ok: false, error: "state too large" };
  return { ok: true, files: out };
}
