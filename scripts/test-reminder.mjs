import assert from "node:assert/strict";
import {
  eventReminderIsDue,
  isReminderStatus,
  paymentReminderSequence,
  reserveAndSend,
} from "../app/src/modules/reminder/logic.ts";

const createdAt = "2026-12-01 00:00:00";
const atDay = (days) => new Date(`2026-12-${String(1 + days).padStart(2, "0")}T00:00:00Z`);

// トリガ条件：入金のお願いは受付から間隔ごと、最大回数まで
assert.equal(paymentReminderSequence(createdAt, atDay(2), 3, 2), null);
assert.equal(paymentReminderSequence(createdAt, atDay(3), 3, 2), 1);
assert.equal(paymentReminderSequence(createdAt, atDay(6), 3, 2), 2);
assert.equal(paymentReminderSequence(createdAt, atDay(9), 3, 2), null);
assert.equal(isReminderStatus("payment", "awaiting_payment"), true);
assert.equal(isReminderStatus("payment", "paid"), false);

// トリガ条件：開催前の対象期間だけ。開催後は遅れて実行されても送らない
assert.equal(eventReminderIsDue("2026-12-10 00:00:00", atDay(7), 1), false);
assert.equal(eventReminderIsDue("2026-12-10 00:00:00", atDay(8), 1), true);
assert.equal(eventReminderIsDue("2026-12-10 00:00:00", new Date("2026-12-10T00:00:00Z"), 1), false);
assert.equal(isReminderStatus("event", "confirmed"), true);
assert.equal(isReminderStatus("event", "received"), false);

// 冪等性：失敗しても予約行は残るため、同じ対象への2回目は送らない。
const reserved = new Set();
const mailLog = [];
let sends = 0;
const candidate = { applicationId: 7, kind: "payment", seq: 1, email: "buyer@example.com", subject: "件名", text: "本文" };
const reserve = async (item) => {
  const key = `${item.applicationId}:${item.kind}:${item.seq}`;
  if (reserved.has(key)) return false;
  reserved.add(key);
  return true;
};
const failingSend = async (item) => {
  sends += 1;
  mailLog.push({ purpose: `reminder_${item.kind}`, ok: 0, errorCode: "NETWORK" });
};
assert.deepEqual(await reserveAndSend(candidate, reserve, failingSend), { sent: true, reserved: true });
assert.deepEqual(await reserveAndSend(candidate, reserve, failingSend), { sent: false, reserved: false });
assert.equal(sends, 1);
assert.deepEqual(mailLog, [{ purpose: "reminder_payment", ok: 0, errorCode: "NETWORK" }]);

console.log("reminder checks passed");
