/** 受付番号：読み間違えにくい文字（Crockford Base32）で8文字、4-4に区切る。 */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const RECEIPT_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

export function newReceiptCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const chars = [...bytes].map((b) => ALPHABET[b & 31]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4).join("")}`;
}

export type TaxRate = 8 | 10;

/** 金額はすべて税込の円。消費税額は明細単位では計算しない。 */
export interface ReceiptLine {
  description: string;
  amountYen: number;
  taxRate: TaxRate;
  quantity?: number;
}

export interface TaxSummary {
  taxRate: TaxRate;
  taxableAmountYen: number;
  taxAmountYen: number;
}

export type ReceiptMailProvider = "cloudflare" | "resend" | "none";

export function receiptMailProvider(value: string | null | undefined): ReceiptMailProvider {
  if (value === "cloudflare" || value === "resend") return value;
  return "none";
}

export function validatePaidPayment(payment: {
  status: string;
  amount: number;
  paidAmount: number | null;
  paidAt: string | null;
} | null): { ok: true } | { ok: false; error: string } {
  if (!payment || payment.status !== "paid") return { ok: false, error: "RECEIPT_PAYMENT_REQUIRED" };
  if (payment.paidAmount !== payment.amount) {
    return { ok: false, error: "RECEIPT_PAYMENT_AMOUNT_MISMATCH" };
  }
  if (!payment.paidAt) return { ok: false, error: "RECEIPT_PAYMENT_DATE_MISSING" };
  return { ok: true };
}

export interface ReceiptSnapshotInput {
  documentType: "receipt" | "invoice";
  recipientName: string;
  issuerName: string;
  issuerAddress?: string;
  registrationNumber?: string | null;
  registrationDate?: string | null;
  transactionDate: string;
  lines: ReceiptLine[];
  simplifiedInvoice?: boolean;
  issuedAt?: string;
}

export interface ReceiptSnapshot extends ReceiptSnapshotInput {
  amountYen: number;
  taxSummaries: TaxSummary[];
  qualified: boolean;
  retentionUntil: string;
  issuedAt: string;
}

/** 税率ごとに税込合計を集めてから、書類ごとに一度だけ切り捨てる。 */
export function summarizeTaxes(lines: ReceiptLine[]): TaxSummary[] {
  const totals = new Map<TaxRate, number>();
  for (const line of lines) {
    if (!Number.isSafeInteger(line.amountYen) || line.amountYen < 0) {
      throw new Error("RECEIPT_INVALID_LINE_AMOUNT");
    }
    if (line.taxRate !== 8 && line.taxRate !== 10) {
      throw new Error("RECEIPT_INVALID_TAX_RATE");
    }
    totals.set(line.taxRate, (totals.get(line.taxRate) ?? 0) + line.amountYen);
  }
  return [...totals.entries()]
    .sort(([left], [right]) => right - left)
    .map(([taxRate, taxableAmountYen]) => ({
      taxRate,
      taxableAmountYen,
      taxAmountYen: Math.floor(taxableAmountYen * taxRate / (100 + taxRate)),
    }));
}

export function normalizeRegistrationNumber(value: string | null | undefined): string | null {
  if (!value) return null;
  const normalized = value.replaceAll("-", "").replaceAll(" ", "").toUpperCase();
  if (!/^T\d{13}$/.test(normalized)) throw new Error("RECEIPT_INVALID_REGISTRATION_NUMBER");
  return normalized;
}

export function japanDate(value: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const normalized = /Z$|[+-]\d{2}:?\d{2}$/.test(value)
    ? value
    : `${value.replace(" ", "T")}Z`;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) throw new Error("RECEIPT_INVALID_DATE");
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Tokyo", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) throw new Error("RECEIPT_INVALID_DATE");
  return `${year}-${month}-${day}`;
}

export function receiptNumberForId(id: number, issuedAt: string): string {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error("RECEIPT_INVALID_ID");
  return `R-${japanDate(issuedAt).slice(0, 4)}-${String(id).padStart(6, "0")}`;
}

export function createReceiptSnapshot(input: ReceiptSnapshotInput): ReceiptSnapshot {
  const registrationNumber = normalizeRegistrationNumber(input.registrationNumber);
  const registrationDate = input.registrationDate ? japanDate(input.registrationDate) : null;
  const transactionDate = japanDate(input.transactionDate);
  const qualified = Boolean(
    registrationNumber
      && registrationDate
      && transactionDate >= registrationDate,
  );
  const lines = input.lines.map((line) => ({ ...line }));
  const taxSummaries = summarizeTaxes(lines);
  return {
    ...input,
    lines,
    transactionDate,
    registrationNumber: qualified ? registrationNumber : null,
    registrationDate,
    qualified,
    amountYen: lines.reduce((sum, line) => sum + line.amountYen, 0),
    taxSummaries,
    // 取引年の12月31日から9年後。課税期間末・申告期限を跨いでも7年を下回らない。
    retentionUntil: `${Number(transactionDate.slice(0, 4)) + 9}-12-31`,
    issuedAt: input.issuedAt ?? new Date().toISOString(),
  };
}

export function newReceiptToken(): string {
  const bytes = new Uint8Array(16); // 128 bits
  crypto.getRandomValues(bytes);
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export async function hashReceiptToken(token: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  return [...digest].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

export function receiptDocumentTitle(
  snapshot: Pick<ReceiptSnapshot, "documentType" | "qualified" | "simplifiedInvoice">,
): string {
  return snapshot.documentType === "receipt" ? "領収書" : "請求書";
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>\"']/g, character => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;",
  })[character] ?? character);
}

export function renderReceiptHtml(snapshot: ReceiptSnapshot, receiptNumber: string): string {
  const title = receiptDocumentTitle(snapshot);
  const rows = snapshot.lines.map((line) => {
    const reduced = line.taxRate === 8 ? " ※軽減税率対象" : "";
    return `<tr><td>${escapeHtml(line.description)}${reduced}</td><td>${line.taxRate}%</td>`
      + `<td class="amount">${line.amountYen.toLocaleString("ja-JP")}円</td></tr>`;
  }).join("");
  const taxes = snapshot.taxSummaries.map((summary) => {
    return `<tr><th>${summary.taxRate}%対象</th>`
      + `<td>${summary.taxableAmountYen.toLocaleString("ja-JP")}円</td>`
      + `<td>消費税 ${summary.taxAmountYen.toLocaleString("ja-JP")}円</td></tr>`;
  }).join("");
  const recipient = snapshot.simplifiedInvoice
    ? ""
    : `<p class="recipient">宛名：${escapeHtml(snapshot.recipientName)}</p>`;
  const registration = snapshot.qualified
    ? `<p>登録番号：${escapeHtml(snapshot.registrationNumber ?? "")}</p>`
    : "";
  const reducedNote = snapshot.lines.some((line) => line.taxRate === 8)
    ? "<p>※軽減税率対象の明細には「※軽減税率対象」と表示しています。</p>" : "";
  const style = [
    "body{font-family:system-ui,-apple-system,\"Hiragino Sans\",sans-serif;color:#17171c;",
    "margin:0;padding:32px;line-height:1.6}.document{max-width:760px;margin:auto}",
    ".number{text-align:right;color:#555}.recipient{font-size:1.2rem;margin:32px 0}",
    "table{border-collapse:collapse;width:100%;margin:24px 0}",
    "th,td{border-bottom:1px solid #ccc;padding:10px;text-align:left}",
    ".amount{text-align:right}.total{font-size:1.35rem;text-align:right;font-weight:700}",
    "@media print{body{padding:0}}",
  ].join("");
  return [
    "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\">",
    "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">",
    `<title>${escapeHtml(title)} ${escapeHtml(receiptNumber)}</title><style>${style}</style>`,
    `</head><body><main class=\"document\"><h1>${escapeHtml(title)}</h1>`,
    `<p class=\"number\">書類番号：${escapeHtml(receiptNumber)}<br>`,
    `お取引日：${escapeHtml(snapshot.transactionDate)}<br>`,
    `発行日：${escapeHtml(japanDate(snapshot.issuedAt))}</p>`,
    recipient,
    `<p>発行者：${escapeHtml(snapshot.issuerName)}</p>`,
    snapshot.issuerAddress ? `<p>住所：${escapeHtml(snapshot.issuerAddress)}</p>` : "",
    registration,
    `<table><thead><tr><th>内容</th><th>税率</th><th class=\"amount\">金額（税込）</th></tr></thead>`,
    `<tbody>${rows}</tbody></table><table>${taxes}</table>`,
    `<p class=\"total\">合計：${snapshot.amountYen.toLocaleString("ja-JP")}円</p>`,
    reducedNote,
    "<p>この書類は電子データとして交付された写しです。",
    "発行済みの書類は変更・削除せず保存しています。</p></main></body></html>",
  ].join("");
}
