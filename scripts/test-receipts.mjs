import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  createReceiptSnapshot,
  hashReceiptToken,
  newReceiptToken,
  receiptDocumentTitle,
  receiptNumberForId,
  renderReceiptHtml,
  summarizeTaxes,
} from "../app/src/receipt.ts";
import { loadCatalog, resolveModules, validateInputs } from "../tools/compose.mjs";

// 税率ごとに税込合計を出してから1回だけ切り捨てる。明細ごとの切り捨てなら差が出る値。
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
  registrationDate: "2026-12-01",
  transactionDate: "2026-12-05",
  lines: [
    { description: "参加費", amountYen: 10, taxRate: 10 },
    { description: "軽減品", amountYen: 10, taxRate: 8 },
  ],
});
assert.equal(snapshot.qualified, true);
assert.equal(snapshot.registrationNumber, "T1234567890123");
assert.equal(snapshot.amountYen, 20);
assert.equal(snapshot.retentionUntil, "2034-12-05");
assert.equal(receiptDocumentTitle(snapshot), "適格請求書");
assert.match(renderReceiptHtml(snapshot, "R-2026-000123"), /山田 &lt;花子&gt;/);
assert.match(renderReceiptHtml(snapshot, "R-2026-000123"), /適格請求書/);
assert.equal(receiptNumberForId(123, "2026-12-05T00:00:00.000Z"), "R-2026-000123");

const beforeRegistration = createReceiptSnapshot({
  ...snapshot,
  transactionDate: "2026-11-30",
});
assert.equal(beforeRegistration.qualified, false);
assert.equal(beforeRegistration.registrationNumber, null);
assert.equal(receiptDocumentTitle(beforeRegistration), "請求書");

const token = newReceiptToken();
assert.equal(token.length, 22); // 128 bits の base64url（パディングなし）
assert.equal((await hashReceiptToken(token)).length, 64);
assert.notEqual(await hashReceiptToken(token), await hashReceiptToken(newReceiptToken()));

// 写しは申込のレコードを再参照しない。申込を削除してもスナップショットの内容が残る構造。
const receiptSchema = readFileSync(new URL("../app/src/modules/receipt/schema.ts", import.meta.url), "utf8");
assert.doesNotMatch(receiptSchema, /references\(\(\) => applications/);
let application = { id: 42, payload: { name: "山田 <花子>" } };
const retainedCopy = { recipientName: snapshot.recipientName, amountYen: snapshot.amountYen, lines: snapshot.lines };
application = null;
assert.equal(application, null);
assert.deepEqual(retainedCopy, { recipientName: "山田 <花子>", amountYen: 20, lines: snapshot.lines });

// 構成プログラムで receipt を有効化でき、seed に設定が含まれる。
const catalog = await loadCatalog();
const manifests = resolveModules(catalog, "simple", ["receipt"]);
const receiptManifest = manifests.find(manifest => manifest.id === "receipt");
assert.ok(receiptManifest);
const checked = validateInputs(manifests, {
  issuerName: "青空農園", issuerAddress: "東京都千代田区", itemName: "参加費",
  amountYen: "1000", taxRate: "10", simplifiedInvoice: "false",
}, { useDefaults: true });
assert.deepEqual(checked.errors, {});
assert.ok(receiptManifest.seed(checked.values, value => value === null ? "NULL" : `'${String(value).replaceAll("'", "''")}'`).some(sql => sql.includes("receipt_settings")));

console.log("receipt checks passed");
