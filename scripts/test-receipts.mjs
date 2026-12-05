import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createReceiptSnapshot,
  hashReceiptToken,
  japanDate,
  newReceiptToken,
  receiptMailProvider,
  receiptDocumentTitle,
  receiptNumberForId,
  renderReceiptHtml,
  summarizeTaxes,
  validatePaidPayment,
} from "../app/src/receipt.ts";
import { loadCatalog, resolveModules, validateInputs } from "../tools/compose.mjs";

// 税率ごとに税込合計を出してから1回だけ切り捨てる。
assert.deepEqual(summarizeTaxes([
  { description: "10% A", amountYen: 10, taxRate: 10 },
  { description: "10% B", amountYen: 10, taxRate: 10 },
  { description: "8% A", amountYen: 10, taxRate: 8 },
  { description: "8% B", amountYen: 10, taxRate: 8 },
]), [
  { taxRate: 10, taxableAmountYen: 20, taxAmountYen: 1 },
  { taxRate: 8, taxableAmountYen: 20, taxAmountYen: 1 },
]);

const snapshot = createReceiptSnapshot({
  documentType: "invoice",
  recipientName: "山田 <花子>",
  issuerName: "青空農園",
  issuerAddress: "東京都千代田区",
  registrationNumber: "T-1234567890123",
  registrationDate: "2026-12-04 15:00:00",
  transactionDate: "2026-12-04 23:00:00Z",
  lines: [
    { description: "参加費", amountYen: 10, taxRate: 10 },
    { description: "軽減品", amountYen: 10, taxRate: 8 },
  ],
});
assert.equal(snapshot.qualified, true);
assert.equal(snapshot.registrationNumber, "T1234567890123");
assert.equal(snapshot.transactionDate, "2026-12-05");
assert.equal(snapshot.amountYen, 20);
assert.equal(snapshot.retentionUntil, "2035-12-31");
const retentionAtYearStart = createReceiptSnapshot({ ...snapshot, transactionDate: "2026-01-01" });
assert.equal(retentionAtYearStart.retentionUntil, "2035-12-31");
const retentionAtYearEnd = createReceiptSnapshot({ ...snapshot, transactionDate: "2026-12-31" });
assert.equal(retentionAtYearEnd.retentionUntil, "2035-12-31");
const retentionAtJstNextYear = createReceiptSnapshot({
  ...snapshot,
  transactionDate: "2026-12-31 15:00:00Z",
});
assert.equal(retentionAtJstNextYear.transactionDate, "2027-01-01");
assert.equal(retentionAtJstNextYear.retentionUntil, "2036-12-31");
assert.equal(receiptDocumentTitle(snapshot), "請求書");
assert.match(renderReceiptHtml(snapshot, "R-2026-000123"), /山田 &lt;花子&gt;/);
assert.match(renderReceiptHtml(snapshot, "R-2026-000123"), /お取引日：2026-12-05/);
assert.match(renderReceiptHtml(snapshot, "R-2026-000123"), /※軽減税率対象/);
assert.match(renderReceiptHtml(snapshot, "R-2026-000123"), /軽減税率対象の明細/);
assert.doesNotMatch(renderReceiptHtml(snapshot, "R-2026-000123"), /適格請求書/);
assert.equal(receiptNumberForId(123, "2026-12-05T00:00:00.000Z"), "R-2026-000123");

assert.equal(japanDate("2026-12-04 23:00:00Z"), "2026-12-05");
assert.equal(japanDate("2026-01-01 00:00:00Z"), "2026-01-01");
assert.equal(japanDate("2026-12-31 15:00:00Z"), "2027-01-01");

const beforeRegistration = createReceiptSnapshot({
  ...snapshot,
  transactionDate: "2026-11-30",
});
assert.equal(beforeRegistration.qualified, false);
assert.equal(beforeRegistration.registrationNumber, null);
assert.equal(receiptDocumentTitle(beforeRegistration), "請求書");

const sameDayRegistration = createReceiptSnapshot({
  ...snapshot,
  registrationDate: "2026-12-04 15:00:00Z",
});
assert.equal(sameDayRegistration.qualified, true);
const previousDayRegistration = createReceiptSnapshot({
  ...snapshot,
  transactionDate: "2026-12-04 14:59:59Z",
  registrationDate: "2026-12-04 15:00:00Z",
});
assert.equal(previousDayRegistration.qualified, false);

assert.deepEqual(validatePaidPayment({ status: "paid", amount: 2500, paidAmount: 2500,
  paidAt: "2026-12-04 23:00:00" }), { ok: true });
assert.deepEqual(validatePaidPayment({ status: "paid", amount: 2500, paidAmount: 2499,
  paidAt: "2026-12-04 23:00:00" }), { ok: false, error: "RECEIPT_PAYMENT_AMOUNT_MISMATCH" });
assert.deepEqual(validatePaidPayment(null), { ok: false, error: "RECEIPT_PAYMENT_REQUIRED" });

assert.equal(receiptMailProvider("cloudflare"), "cloudflare");
assert.equal(receiptMailProvider("resend"), "resend");
assert.equal(receiptMailProvider(undefined), "none");
assert.equal(receiptMailProvider("unknown"), "none");

const token = newReceiptToken();
assert.equal(token.length, 22); // 128 bits の base64url（パディングなし）
assert.equal((await hashReceiptToken(token)).length, 64);
assert.notEqual(await hashReceiptToken(token), await hashReceiptToken(newReceiptToken()));

// 写しは申込のレコードを再参照しない。申込削除後も内容が残る構造。
const receiptSchema = readFileSync(new URL("../app/src/modules/receipt/schema.ts", import.meta.url), "utf8");
assert.doesNotMatch(receiptSchema, /references\(\(\) => applications/);
const retainedCopy = { recipientName: snapshot.recipientName, amountYen: snapshot.amountYen, lines: snapshot.lines };
assert.deepEqual(retainedCopy, { recipientName: "山田 <花子>", amountYen: 20, lines: snapshot.lines });

// 構成プログラムで receipt を有効化でき、seed に設定が含まれる。
const catalog = await loadCatalog();
const manifests = resolveModules(catalog, "simple", ["receipt"]);
const receiptManifest = manifests.find(manifest => manifest.id === "receipt");
assert.ok(receiptManifest);
const checked = validateInputs(manifests, {
  campaignName: "総合確認", priceYen: "1000", issuerName: "青空農園",
  issuerAddress: "東京都千代田区", itemName: "参加費", taxRate: "10", simplifiedInvoice: "false",
}, { useDefaults: true });
assert.deepEqual(checked.errors, {});
assert.ok(receiptManifest.seed(
  checked.values,
  value => value === null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`,
).some(sql => sql.includes("receipt_settings")));

console.log("receipt checks passed");
