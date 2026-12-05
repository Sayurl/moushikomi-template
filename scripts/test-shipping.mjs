import assert from "node:assert/strict";
import { validateFields } from "../app/src/form/fields.ts";
import { decodeCarrierFile, encodeShiftJis } from "../app/src/modules/shipping/encoding.ts";
import { reconcileTrackingRows } from "../app/src/modules/shipping/reconcile.ts";

const sample = 'お申込み,"K7Q2-M9XD"\r\n';
const encoded = encodeShiftJis(sample);
assert.equal(decodeCarrierFile(encoded), sample);
assert.equal(decodeCarrierFile(new TextEncoder().encode(sample)), sample);
assert.equal(decodeCarrierFile(new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode(sample)])), sample);
assert.throws(() => encodeShiftJis("𠮷"), /表現できない文字.*𠮷/);

const fields = [
  { key: "name", label: "氏名", type: "text", required: true, width: "full", role: "recipient_name" },
  { key: "zip", label: "郵便番号", type: "postal_code", required: true, width: "half", role: "postal_code" },
  { key: "tel", label: "電話", type: "tel", required: true, width: "half", role: "phone" },
  { key: "address", label: "住所", type: "text", required: true, width: "full", role: "address1" },
  { key: "email", label: "メールアドレス", type: "email", required: true, width: "full" },
];
assert.deepEqual(validateFields(fields), { ok: true });
assert.equal(validateFields([...fields, { ...fields[0], key: "other" }]).ok, false);
assert.equal(validateFields(fields.map(field => field.key === "zip" ? { ...field, type: "number" } : field)).ok, false);

const matched = reconcileTrackingRows([
  { orderRef: "K7Q2-M9XD", trackingNumber: "123456" },
  { orderRef: "NOPE", trackingNumber: "654321" },
], [{ receiptCode: "K7Q2-M9XD", applicationId: 1, shipmentId: 2,
  status: "paid", carrier: "yamato", shipmentStatus: "pending" }], "yamato");
assert.equal(matched[0].ok, true);
assert.equal(matched[1].ok, false);
const split = reconcileTrackingRows([
  { orderRef: "K7Q2-M9XD", trackingNumber: "123456" },
  { orderRef: "K7Q2-M9XD", trackingNumber: "654321" },
], [
  { receiptCode: "K7Q2-M9XD", applicationId: 1, shipmentId: 2,
    status: "paid", carrier: "yamato", shipmentStatus: "pending" },
  { receiptCode: "K7Q2-M9XD", applicationId: 1, shipmentId: 3,
    status: "paid", carrier: "yamato", shipmentStatus: "pending" },
], "yamato");
assert.equal(split.every(row => row.ok), true);
assert.equal(split[0].ok, true);
assert.equal(split[1].ok, true);
console.log("shipping checks passed");
