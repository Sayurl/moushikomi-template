import assert from "node:assert/strict";
import {
  isShiftJisSafe,
  parseJapanPostIssued,
  parseSagawaIssued,
  parseYamatoB2Issued,
  toJapanPost,
  toSagawaEhiden,
  toYamatoB2,
} from "../app/src/modules/shipping/carriers/index.ts";

const party = {
  name: "山田花子",
  postalCode: "100-0001",
  address1: "東京都千代田区千代田",
  address2: "1号館101",
  phone: "090-1234-5678",
};
const records = [
  {
    orderRef: "K7Q2-M9XD", recipient: party, sender: { ...party, name: "青空農園" },
    itemName: "りんご", shipDate: "2026-12-05", deliveryDate: "2026-12-06",
    deliveryTime: "morning", temperature: "refrigerated", quantity: 1,
  },
  {
    orderRef: "R4P8-T2LA", recipient: { ...party, name: "鈴木一郎" }, sender: { ...party, name: "青空農園" },
    itemName: "みかん", shipDate: "2026-12-05", deliveryDate: "2026-12-07",
    deliveryTime: "14-16", temperature: "frozen", quantity: 2,
  },
];

function table(content) {
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < content.length; i++) {
    const c = content[i];
    if (quoted) {
      if (c === '"' && content[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n") { row.push(cell.replace(/\r$/, "")); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  return rows;
}

function assertCrLfOnly(content) {
  assert.match(content, /\r\n/);
  assert.equal(/(^|[^\r])\n/.test(content), false, "CSVに裸のLFが含まれないこと");
}

const yamato = toYamatoB2(records, { invoiceType: "0", billingCustomerCode: "1234567890", fareManagementNumber: "01" });
assert.equal(yamato.ok, true);
assert.equal(yamato.value.encoding, "shift_jis");
const y = table(yamato.value.content);
assertCrLfOnly(yamato.value.content);
assert.equal(y[0].length, 18);
assert.equal(y[0][0], "お客様管理番号");
assert.equal(y[0][1], "送り状種類");
assert.equal(y[1][2], "1");
assert.equal(y[2][2], "2");
assert.equal(y[1][3], "2026/12/05");
assert.equal(y[1][4], "2026/12/06");
assert.equal(y[1][5], "0812");
assert.equal(y[2][5], "1416");

const quotedRecord = [{
  ...records[0],
  recipient: { ...party, name: '山田, "花子"\r\n様' },
}];
const quotedOutput = toYamatoB2(quotedRecord);
assert.equal(quotedOutput.ok, true);
assertCrLfOnly(quotedOutput.value.content);
assert.equal(table(quotedOutput.value.content)[1][7], '山田, "花子"\r\n様');

const sagawa = toSagawaEhiden(records, { customerCode: "123456789012", senderCode: "SENDER" });
assert.equal(sagawa.ok, true);
assert.equal(sagawa.value.encoding, "utf-8");
const s = table(sagawa.value.content);
assertCrLfOnly(sagawa.value.content);
assert.equal(s[0].length, 24);
assert.equal(s[0][3], "お届け先住所1（必須）");
assert.equal(s[0][5], "お届け先名称1（必須）");
assert.equal(s[1][7], "K7Q2-M9XD");
assert.equal(s[1][18], "20261205");
assert.equal(s[1][20], ""); // e飛伝Ⅲ time code not confirmed; deliberately unspecified
assert.equal(s[1][21], ""); // e飛伝Ⅲ cooling code not confirmed; deliberately unspecified
assert.equal(toSagawaEhiden(Array.from({ length: 999 }, (_, i) => ({ ...records[0], orderRef: `A${i}` })).slice(0, 999)).ok, true);
const overSagawaRows = toSagawaEhiden(Array.from({ length: 1000 }, (_, i) => ({ ...records[0], orderRef: `A${i}` })));
assert.equal(overSagawaRows.ok, false);
assert.ok(overSagawaRows.errors.some((error) => error.orderRef === "" && error.field === "file"));

const japanPost = toJapanPost(records);
assert.equal(japanPost.ok, true);
assert.equal(japanPost.value.encoding, "shift_jis");
const p = table(japanPost.value.content);
assertCrLfOnly(japanPost.value.content);
assert.equal(p[0].length, 18);
assert.equal(p[0][0], "お客様管理番号");
assert.equal(p[0][4], "お届け先電話番号");
assert.equal(p[1][1], "20261205");
assert.equal(p[1][2], ""); // product type has no default because its value range depends on contract
assert.equal(p[1][3], ""); // R cooling value not confirmed
assert.equal(p[2][3], "");
assert.equal(p[1][15], ""); // delivery date format not confirmed
assert.equal(p[1][16], ""); // R custom filter's delivery code not confirmed

const tooLong = [{ ...records[0], orderRef: "A".repeat(51) }];
assert.equal(toYamatoB2(tooLong).ok, false);
assert.equal(toYamatoB2([{ ...records[0], orderRef: "注文ＡＢ" }]).ok, false);
assert.equal(toSagawaEhiden([{ ...records[0], itemName: "あ".repeat(17) }]).ok, false);
assert.equal(toJapanPost([{ ...records[0], orderRef: "A".repeat(16) }]).ok, false);
for (const convert of [toYamatoB2, toSagawaEhiden, toJapanPost]) {
  assert.equal(convert([{ ...records[0], orderRef: "注文😀" }]).ok, false);
}
assert.equal(isShiftJisSafe("東京都・りんご"), true);
assert.equal(isShiftJisSafe("注文😀"), false);

const issuedYamato = parseYamatoB2Issued('"お客様管理番号","伝票番号"\r\n"K7Q2-M9XD","123, ""ABC""\r\n456"\r\n\r\n"","555"\r\n\r\n"R4P8-T2LA",""');
const issuedSagawa = parseSagawaIssued('"お客様管理番号","お問い合わせ送り状No."\r\n"K7Q2-M9XD","123456789012"\r\n"R4P8-T2LA","123456789013"\r\n');
const issuedJapanPost = parseJapanPostIssued('"お客様管理番号","お問い合わせ番号"\r\n"K7Q2-M9XD","123456789012"\r\n"R4P8-T2LA","123456789013"\r\n');
assert.deepEqual(issuedYamato.rows, [{ orderRef: "K7Q2-M9XD", trackingNumber: '123, "ABC"\r\n456' }]);
assert.deepEqual(issuedYamato.errors, [
  "5行目: 注文番号または送り状番号が空です",
  "7行目: 注文番号または送り状番号が空です",
]);
for (const parsed of [issuedSagawa, issuedJapanPost]) {
  assert.deepEqual(parsed.errors, []);
  assert.deepEqual(parsed.rows, [
    { orderRef: "K7Q2-M9XD", trackingNumber: "123456789012" },
    { orderRef: "R4P8-T2LA", trackingNumber: "123456789013" },
  ]);
}

console.log("carrier tests passed");
