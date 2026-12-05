import assert from "node:assert/strict";
import { publicCampaignChoice, publishedRevisionForCopy, reminderSettingsForCopy,
  campaignPriceEditable, validCampaignId } from "../app/src/campaign-policy.ts";
import { parseCapacityInput, localDateTimeToUtc, parseDeadlineInput, validUtcDateTime,
  UNLIMITED_CAPACITY } from "../app/src/campaign-policy.ts";

for (const value of ["abc", "a12", "spring-2026", "a".repeat(32)]) {
  assert.equal(validCampaignId(value), true);
}
for (const value of ["ab", "Upper", "has_underscore", "a".repeat(33), ""] ) {
  assert.equal(validCampaignId(value), false);
}

assert.deepEqual(publicCampaignChoice([]), { kind: "empty" });
assert.deepEqual(publicCampaignChoice([{ id: "summer" }]), { kind: "single", id: "summer" });
assert.deepEqual(publicCampaignChoice([{ id: "a01" }, { id: "b01" }]), {
  kind: "list", campaigns: [{ id: "a01" }, { id: "b01" }],
});
assert.equal(campaignPriceEditable([]), false);
assert.equal(campaignPriceEditable(["buyers", "capacity"]), false);
assert.equal(campaignPriceEditable(["bank-transfer"]), true);
assert.equal(campaignPriceEditable(["stripe"]), true);

assert.deepEqual(parseCapacityInput("", 2), { ok: true, capacity: null });
assert.deepEqual(parseCapacityInput("3", 2), { ok: true, capacity: 3 });
for (const value of ["0", "-1", "1.5", "1e2"]) {
  assert.equal(parseCapacityInput(value, 0).ok, false, `invalid capacity ${value} should be rejected`);
}
assert.deepEqual(parseCapacityInput("1", 2), {
  ok: false, error: "定員は受付済みの2件より小さくできません。",
});
assert.equal(UNLIMITED_CAPACITY, Number.MAX_SAFE_INTEGER);
assert.equal(localDateTimeToUtc("2026-12-05T09:30", -540), "2026-12-05 00:30:00");
assert.equal(localDateTimeToUtc("2026-02-30T09:30", -540), null);
assert.deepEqual(parseDeadlineInput("2026-12-05T09:30", "-540"), {
  ok: true, deadline: "2026-12-05 00:30:00",
});
assert.deepEqual(parseDeadlineInput("", ""), { ok: true, deadline: null });
assert.deepEqual(parseDeadlineInput("2026-02-30T09:30", "-540"), { ok: false });
assert.deepEqual(parseDeadlineInput("2026-12-05T09:30", "bad"), { ok: false });
assert.equal(validUtcDateTime("2026-12-05 00:30:00"), true);
assert.equal(validUtcDateTime("2026-02-30 00:30:00"), false);

const revisions = [
  { id: 1, status: "published", fields: "published-old" },
  { id: 2, status: "draft", fields: "draft" },
  { id: 3, status: "published", fields: "published-new" },
];
assert.equal(publishedRevisionForCopy(revisions)?.fields, "published-new");
assert.equal(publishedRevisionForCopy([{ id: 1, status: "draft" }]), null);
assert.deepEqual(reminderSettingsForCopy({ eventAt: "2027-01-01", eventEnabled: 1,
  paymentEnabled: 1, paymentAfterDays: 4 }), {
  eventAt: null, eventEnabled: 0, paymentEnabled: 1, paymentAfterDays: 4,
});
console.log("campaign policy tests passed");
