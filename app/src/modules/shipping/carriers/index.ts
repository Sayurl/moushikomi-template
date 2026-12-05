import type {
  CarrierError,
  CarrierResult,
  CarrierCsv,
  JapanPostOptions,
  Party,
  SagawaOptions,
  ShipmentRecord,
  TrackingRow,
  YamatoOptions,
} from "./types.ts";

const CRLF = "\r\n";
const quote = (value: string): string => `"${value.replaceAll('"', '""')}"`;
const csv = (header: string[], rows: string[][]): string =>
  [header, ...rows].map((row) => row.map(quote).join(",")).join(CRLF) + CRLF;
const ymd = (date: string): string => date.replaceAll("-", "");
const cleanPostal = (value: string): string => value.replaceAll("-", "");

/**
 * Conservative character-range check for common Shift_JIS/JIS X 0208 text.
 * This is a heuristic, not an encoder: some characters inside these ranges are
 * absent from a particular Shift_JIS mapping and a few vendor extensions pass.
 */
export function isShiftJisSafe(value: string): boolean {
  return [...value].every((character) => {
    const code = character.codePointAt(0)!;
    return code <= 0x7e || code === 0x00a5 || code === 0x203e ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0x3040 && code <= 0x30ff) ||
      (code >= 0x31f0 && code <= 0x31ff) ||
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff01 && code <= 0xff60) ||
      (code >= 0xff61 && code <= 0xff9f) ||
      (code >= 0xffe0 && code <= 0xffe6);
  });
}

const timeCodes: Record<NonNullable<ShipmentRecord["deliveryTime"]>, string> = {
  morning: "0812",
  "12-14": "1416",
  "14-16": "1416",
  "16-18": "1618",
  "18-20": "1820",
  "19-21": "1921",
};

function validate(records: ShipmentRecord[], limits: Record<string, number>): CarrierError[] {
  const errors: CarrierError[] = [];
  const add = (record: ShipmentRecord, field: string, value: string, max: number) => {
    if ([...value].length > max) errors.push({ orderRef: record.orderRef, field, message: `${max}文字を超えています` });
  };
  for (const record of records) {
    const values: Record<string, string> = {
      orderRef: record.orderRef,
      "recipient.name": record.recipient.name,
      "recipient.phone": record.recipient.phone,
      "recipient.postalCode": cleanPostal(record.recipient.postalCode),
      "recipient.address1": record.recipient.address1,
      "recipient.address2": record.recipient.address2 ?? "",
      "sender.name": record.sender.name,
      "sender.phone": record.sender.phone,
      "sender.postalCode": cleanPostal(record.sender.postalCode),
      "sender.address1": record.sender.address1,
      "sender.address2": record.sender.address2 ?? "",
      itemName: record.itemName,
    };
    for (const [field, max] of Object.entries(limits)) add(record, field, values[field] ?? "", max);
    for (const [field, value] of Object.entries(values)) {
      if (value && !isShiftJisSafe(value)) errors.push({ orderRef: record.orderRef, field, message: "Shift_JISで表現できない可能性がある文字を含みます" });
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(record.shipDate)) errors.push({ orderRef: record.orderRef, field: "shipDate", message: "YYYY-MM-DD形式で指定してください" });
    if (record.deliveryDate && !/^\d{4}-\d{2}-\d{2}$/.test(record.deliveryDate)) errors.push({ orderRef: record.orderRef, field: "deliveryDate", message: "YYYY-MM-DD形式で指定してください" });
  }
  return errors;
}

function result(filename: string, content: string, encoding: CarrierCsv["encoding"], errors: CarrierError[]): CarrierResult {
  return errors.length ? { ok: false, errors } : { ok: true, value: { filename, content, encoding } };
}

const sagawaLimits = {
  orderRef: 16,
  "recipient.name": 16,
  "recipient.phone": 14,
  "recipient.postalCode": 8,
  "recipient.address1": 16,
  "recipient.address2": 16,
  "sender.name": 16,
  "sender.phone": 14,
  "sender.postalCode": 8,
  "sender.address1": 16,
  "sender.address2": 16,
  itemName: 32,
};

const date = (value?: string) => value ? ymd(value) : "";
const slashDate = (value?: string) => value ? value.replaceAll("-", "/") : "";

export function toYamatoB2(records: ShipmentRecord[], options: YamatoOptions = {}): CarrierResult {
  const errors = validate(records, { orderRef: 50 });
  for (const record of records) {
    // The product's example order reference contains hyphens; otherwise accept ASCII alphanumerics only.
    if (!/^[A-Za-z0-9-]+$/.test(record.orderRef)) {
      errors.push({ orderRef: record.orderRef, field: "orderRef", message: "半角英数字（および注文番号の区切りハイフン）のみ使用できます" });
    }
  }
  const invoiceType = options.invoiceType ?? "0";
  if (!(invoiceType === "0" || invoiceType === "2" || invoiceType === "5")) {
    errors.push({ orderRef: "", field: "invoiceType", message: "0（発払い）・2（コレクト）・5（着払い）を指定してください" });
  }
  const header = ["お客様管理番号", "送り状種類", "クール区分", "出荷予定日", "お届け予定（指定）日", "配達時間帯", "お届け先電話番号", "お届け先名", "お届け先郵便番号", "お届け先住所", "お届け先建物名", "ご依頼主電話番号", "ご依頼主名", "ご依頼主郵便番号", "ご依頼主住所", "品名１", "ご請求顧客コード", "運賃管理番号"];
  const rows = records.map((r) => [r.orderRef, invoiceType,
    r.temperature === "normal" ? "0" : r.temperature === "refrigerated" ? "1" : "2",
    slashDate(r.shipDate), slashDate(r.deliveryDate), r.deliveryTime ? timeCodes[r.deliveryTime] : "",
    r.recipient.phone, r.recipient.name, cleanPostal(r.recipient.postalCode), r.recipient.address1,
    r.recipient.address2 ?? "", r.sender.phone, r.sender.name, cleanPostal(r.sender.postalCode),
    r.sender.address1, r.itemName, options.billingCustomerCode ?? "", options.fareManagementNumber ?? ""]);
  return result("yamato-b2.csv", csv(header, rows), "shift_jis", errors);
}

export function toSagawaEhiden(records: ShipmentRecord[], options: SagawaOptions = {}): CarrierResult {
  const errors = validate(records, sagawaLimits);
  if (records.length + 1 > 1000) {
    errors.push({ orderRef: "", field: "file", message: "取込ファイルはヘッダー行を含めて1,000行までです" });
  }
  if (options.customerCode && options.customerCode.length > 12) errors.push({ orderRef: "", field: "customerCode", message: "12桁を超えています" });
  if (options.senderCode && options.senderCode.length > 12) errors.push({ orderRef: "", field: "senderCode", message: "12桁を超えています" });
  for (const record of records) {
    const itemBytes = [...record.itemName].reduce((sum, character) => sum + (character.codePointAt(0)! <= 0x7f ? 1 : 2), 0);
    if (itemBytes > 32) errors.push({ orderRef: record.orderRef, field: "itemName", message: "32バイト（全角16文字）を超えています" });
  }
  const header = ["お届け先コード取得区分", "お届け先電話番号", "お届け先郵便番号", "お届け先住所1（必須）", "お届け先住所2", "お届け先名称1（必須）", "お届け先名称2", "お客様管理番号", "お客様コード", "荷送人電話番号", "ご依頼主コード", "ご依頼主電話番号", "ご依頼主郵便番号", "ご依頼主住所1", "ご依頼主住所2", "ご依頼主名称1", "ご依頼主名称2", "品名1", "出荷予定日", "配達指定日", "配達時間帯", "クール区分", "個数", "記事"];
  const rows = records.map((r) => ["0", r.recipient.phone, cleanPostal(r.recipient.postalCode), r.recipient.address1,
    r.recipient.address2 ?? "", r.recipient.name, "", r.orderRef, options.customerCode ?? "",
    r.sender.phone, options.senderCode ?? "", r.sender.phone, cleanPostal(r.sender.postalCode), r.sender.address1, r.sender.address2 ?? "", r.sender.name, "",
    r.itemName, date(r.shipDate), "", /* 配達指定日の形式は未確認のため空欄にする。 */ "", "", String(r.quantity ?? 1), r.note ?? ""]);
  return result("sagawa-ehiden3.csv", csv(header, rows), "utf-8", errors);
}

export function toJapanPost(records: ShipmentRecord[], options: JapanPostOptions = {}): CarrierResult {
  // The selected R filter uses the official 15-character order-reference field size.
  const errors = validate(records, { orderRef: 15 });
  const header = ["お客様管理番号", "発送予定日", "郵便種別", "保冷種別", "お届け先電話番号", "お届け先郵便番号", "お届け先住所", "お届け先住所2", "お届け先名称", "ご依頼主電話番号", "ご依頼主郵便番号", "ご依頼主住所", "ご依頼主住所2", "ご依頼主名称", "商品名称", "配達指定日", "配達時間帯区分", "記事"];
  // 発送予定日の書式は未確認だが、YYYYMMDDで出力する。
  const rows = records.map((r) => [r.orderRef, date(r.shipDate), options.productType ?? "",
    "", // 保冷種別はゆうプリRの該当フィルタ値が未確認のため空欄。
    r.recipient.phone, cleanPostal(r.recipient.postalCode), r.recipient.address1, r.recipient.address2 ?? "", r.recipient.name,
    r.sender.phone, cleanPostal(r.sender.postalCode), r.sender.address1, r.sender.address2 ?? "", r.sender.name,
    r.itemName, "", // 配達指定日の形式が未確認のため出力しない。
    "", r.note ?? ""]);
  // 日本郵便フィルタの出力文字コードは未確認のため、互換性候補としてShift_JISを選択。
  return result("japan-post-yu-pri-r.csv", csv(header, rows), "shift_jis", errors);
}

type ParsedCsv = { headers: string[]; records: { fields: string[]; line: number }[] };
function parseCsv(text: string): ParsedCsv {
  const rows: { fields: string[]; line: number }[] = [];
  let row: string[] = [], value = "", quoted = false;
  let physicalLine = 1, rowStartLine = 1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { value += '"'; i++; }
      else if (c === '"') quoted = false;
      else {
        value += c;
        if (c === "\n") physicalLine++;
      }
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(value); value = ""; }
    else if (c === "\n") {
      row.push(value.replace(/\r$/, ""));
      rows.push({ fields: row, line: rowStartLine });
      row = [];
      value = "";
      physicalLine++;
      rowStartLine = physicalLine;
    }
    else value += c;
  }
  if (value || row.length) {
    row.push(value.replace(/\r$/, ""));
    rows.push({ fields: row, line: rowStartLine });
  }
  const headers = (rows.shift()?.fields ?? []).map((h) => h.trim().replace(/^\uFEFF/, ""));
  return { headers, records: rows.filter((r) => r.fields.some((cell) => cell.trim() !== "")) };
}

function parseIssued(text: string, trackingNames: string[]): { rows: TrackingRow[]; errors: string[] } {
  const { headers, records } = parseCsv(text);
  const orderIndex = headers.findIndex((h) => ["お客様管理番号", "管理番号", "注文番号"].includes(h));
  const trackingIndex = headers.findIndex((h) => trackingNames.includes(h));
  if (orderIndex < 0 || trackingIndex < 0) return { rows: [], errors: ["ヘッダー行に照合キー（お客様管理番号等）と送り状番号の列がありません"] };
  const rows: TrackingRow[] = [], errors: string[] = [];
  records.forEach(({ fields, line }) => {
    const orderRef = fields[orderIndex]?.trim() ?? "", trackingNumber = fields[trackingIndex]?.trim() ?? "";
    if (!orderRef || !trackingNumber) errors.push(`${line}行目: 注文番号または送り状番号が空です`);
    else rows.push({ orderRef, trackingNumber });
  });
  return { rows, errors };
}

export const parseYamatoB2Issued = (text: string) => parseIssued(text, ["伝票番号", "送り状番号"]);
export const parseSagawaIssued = (text: string) => parseIssued(text, ["お問い合わせ送り状No.", "お問い合わせ送り状Ｎｏ．", "送り状番号", "伝票番号"]);
export const parseJapanPostIssued = (text: string) => parseIssued(text, ["お問い合わせ番号", "追跡番号"]);

