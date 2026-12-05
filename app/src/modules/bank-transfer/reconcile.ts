export type BankColumns = { date: number; amount: number; name: number; balance: number | null };
export type BankRow = { date: string; amount: number; name: string; balance?: string };
export type PaymentReference = {
  receiptCode: string;
  applicationId: number;
  status: string;
  amount: number;
  paymentStatus: string | null;
};
export type BankMatch =
  | { kind: "automatic"; row: BankRow; applicationId: number }
  | { kind: "candidate"; row: BankRow; applicationId: number; reason: string }
  | { kind: "other" };

const aliases = {
  date: ["日付", "取引日", "お取引日"],
  amount: ["金額", "入金額", "お預り金額", "お預入金額"],
  name: ["振込依頼人名", "摘要", "お取引内容", "内容"],
  balance: ["残高"],
} as const;

export function detectBankColumns(headers: string[]): Partial<BankColumns> {
  const find = (names: readonly string[]) => headers.findIndex((header) => names.includes(header.trim()));
  const date = find(aliases.date);
  const amount = find(aliases.amount);
  const name = find(aliases.name);
  const balance = find(aliases.balance);
  return { ...(date >= 0 ? { date } : {}), ...(amount >= 0 ? { amount } : {}),
    ...(name >= 0 ? { name } : {}), ...(balance >= 0 ? { balance } : {}) };
}

export function normalizeRemitter(value: string): string {
  return value.normalize("NFKC").replace(/[\s\p{Dash_Punctuation}ー−‐‑‒–—―]/gu, "").toUpperCase();
}

export function reconcileBankRows(rows: BankRow[], refs: PaymentReference[]): BankMatch[] {
  return rows.map((row): BankMatch => {
    const remitter = normalizeRemitter(row.name);
    const ref = refs.find((item) => remitter.includes(item.receiptCode.replaceAll("-", "").toUpperCase()));
    if (!ref) return { kind: "other" };
    if (ref.status !== "awaiting_payment") {
      return {
        kind: "candidate", row, applicationId: ref.applicationId,
        reason: "申込が未入金の状態ではありません",
      };
    }
    if (ref.paymentStatus !== "created") {
      return {
        kind: "candidate", row, applicationId: ref.applicationId,
        reason: "未入金の振込データがありません",
      };
    }
    if (row.amount !== ref.amount) {
      return {
        kind: "candidate", row, applicationId: ref.applicationId, reason: "入金額が期待額と異なります",
      };
    }
    return { kind: "automatic", row, applicationId: ref.applicationId };
  });
}

export async function hashBankRow(row: BankRow, occurrence = 1): Promise<string> {
  const fields = [row.date, String(row.amount), normalizeRemitter(row.name), row.balance ?? String(occurrence)];
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fields.join("\u001f")));
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function parseBankCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted && char === '"' && text[i + 1] === '"') { cell += '"'; i++; }
    else if (char === '"') quoted = !quoted;
    else if (!quoted && char === ",") { row.push(cell); cell = ""; }
    else if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((item) => item.some((value) => value.trim()));
}
