import assert from "node:assert/strict";
import { publicCampaignChoice, publishedRevisionForCopy, reminderSettingsForCopy,
  campaignPriceEditable, validCampaignId } from "../app/src/campaign-policy.ts";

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
