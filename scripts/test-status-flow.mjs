import assert from "node:assert/strict";
import { canTransition, DEFAULT_FLOWS, parseFlow, selectableStatuses, validateFlow } from "../app/src/status/flow.ts";

assert.equal(validateFlow([...DEFAULT_FLOWS.sales]).ok, true);
assert.equal(validateFlow(["confirmed", "received"]).ok, false); // 受付で始まらない
assert.equal(validateFlow(["received", "paid", "paid"]).ok, false); // 重複
assert.equal(validateFlow(["received", "cancelled"]).ok, false); // キャンセルは別扱い
assert.equal(validateFlow(["received", "bogus"]).ok, false);
assert.equal(validateFlow(["received"]).ok, false);
assert.deepEqual(parseFlow("not json"), ["received", "confirmed", "accepted"]);
assert.deepEqual(parseFlow(null), ["received", "confirmed", "accepted"]);

const sales = [...DEFAULT_FLOWS.sales];
assert.equal(canTransition(sales, "received", "paid").ok, true); // 飛ばしてもよい（訂正を許す）
assert.equal(canTransition(sales, "paid", "received").ok, true); // 戻してもよい
assert.equal(canTransition(sales, "paid", "accepted").ok, false); // 流れに無い
assert.equal(canTransition(sales, "paid", "cancelled").ok, true); // キャンセルはいつでも
assert.equal(canTransition(sales, "paid", "paid").ok, false);
assert.equal(canTransition(sales, "paid", "nope").ok, false);
// 流れの外にいる申込は、今の状態も選択肢に残す
assert.deepEqual(selectableStatuses(["received", "confirmed", "accepted"], "shipped")[0], "shipped");
console.log("status flow checks passed");
