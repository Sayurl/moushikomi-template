import assert from "node:assert/strict";
import { detectBankColumns, hashBankRow, normalizeRemitter, parseBankCsv, reconcileBankRows } from
  "../app/src/modules/bank-transfer/reconcile.ts";

assert.deepEqual(detectBankColumns(["取引日", "お預入金額", "振込依頼人名", "残高"]),
  { date: 0, amount: 1, name: 2, balance: 3 });
assert.deepEqual(detectBankColumns(["日付", "受付番号", "摘要"]), { date: 0, name: 2 });
assert.equal(normalizeRemitter(" ｋ７ｑ２－ｍ９ｘｄ　 ｻﾄｳ "), "K7Q2M9XDサトウ");
const rows = [
  { date: "2026/12/01", amount: 2500, name: "K7Q2-M9XD ｻﾄｳ" },
  { date: "2026/12/02", amount: 2000, name: "A1B2C3D4 ｻﾄｳ" },
  { date: "2026/12/03", amount: 900, name: "別の取引" },
];
const refs = [
  { receiptCode: "K7Q2-M9XD", applicationId: 1, status: "awaiting_payment", amount: 2500, paymentStatus: "created" },
  { receiptCode: "A1B2-C3D4", applicationId: 2, status: "awaiting_payment", amount: 2500, paymentStatus: "created" },
  { receiptCode: "E5F6-G7H8", applicationId: 3, status: "paid", amount: 2500, paymentStatus: "paid" },
  { receiptCode: "J1K2-L3M4", applicationId: 4, status: "awaiting_payment", amount: 2500, paymentStatus: null },
  { receiptCode: "N5P6-Q7R8", applicationId: 5, status: "awaiting_payment", amount: 2500, paymentStatus: "created" },
];
assert.deepEqual(reconcileBankRows(rows, refs).map((match) => match.kind), ["automatic", "candidate", "other"]);
const candidateRows = [
  { date: "2026/12/04", amount: 2500, name: "E5F6G7H8ｻﾄｳ" },
  { date: "2026/12/05", amount: 2500, name: "J1K2L3M4ｻﾄｳ" },
  { date: "2026/12/06", amount: 2000, name: "N5P6Q7R8ｻﾄｳ" },
];
const candidateMatches = reconcileBankRows(candidateRows, refs);
assert.deepEqual(candidateMatches.map((match) => match.kind), ["candidate", "candidate", "candidate"]);
assert.match(candidateMatches[0].reason, /未入金の状態/);
assert.match(candidateMatches[1].reason, /未入金の振込データ/);
assert.match(candidateMatches[2].reason, /期待額と異なります/);
const withBalance = { ...rows[0], balance: "10000" };
assert.notEqual(await hashBankRow(rows[0]), await hashBankRow(withBalance));
assert.equal(await hashBankRow(withBalance), await hashBankRow({ ...rows[0], balance: "10000" }));
assert.equal(await hashBankRow(withBalance, 1), await hashBankRow(withBalance, 2));
assert.notEqual(await hashBankRow(rows[0], 1), await hashBankRow(rows[0], 2));
const repeatedNoBalanceRow = { date: "2026/12/07", amount: 2500, name: "K7Q2-M9XD ｻﾄｳ" };
const repeatedNoBalanceRows = [repeatedNoBalanceRow, repeatedNoBalanceRow];
const repeatedCounts = new Map();
const importOccurrences = repeatedNoBalanceRows.map((row) => {
  const key = `${row.date}\u001f${row.amount}\u001f${normalizeRemitter(row.name)}`;
  const occurrence = (repeatedCounts.get(key) ?? 0) + 1;
  repeatedCounts.set(key, occurrence);
  return occurrence;
});
assert.deepEqual(importOccurrences, [1, 2]);
const importHashes = await Promise.all(repeatedNoBalanceRows.map((row, index) =>
  hashBankRow(row, importOccurrences[index])));
const occurrenceFromCandidateForm = importOccurrences[1];
const confirmationHash = await hashBankRow(repeatedNoBalanceRows[1], occurrenceFromCandidateForm);
assert.equal(confirmationHash, importHashes[1]);
assert.notEqual(confirmationHash, await hashBankRow(repeatedNoBalanceRows[1], 1));
const csv = parseBankCsv('日付,摘要,金額\r\n2026/12/01,"K7Q2, M9XD",2500\r\n');
assert.deepEqual(csv, [["日付", "摘要", "金額"], ["2026/12/01", "K7Q2, M9XD", "2500"]]);
console.log("bank checks passed");
