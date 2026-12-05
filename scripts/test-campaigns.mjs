import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { presets } from "../app/src/presets.ts";

const base = process.env.CAMPAIGNS_TEST_URL ?? "http://127.0.0.1:5208";
const adminKey = process.env.CAMPAIGNS_TEST_ADMIN_KEY;
if (!adminKey) {
  console.log("skip: CAMPAIGNS_TEST_ADMIN_KEY が無いので開発サーバー結合テストを飛ばします");
  process.exit(0);
}

const headers = { Authorization: `Bearer ${adminKey}` };
const marker = randomBytes(6).toString("hex");
const id = `test-${marker}`;
const d1Directory = join(process.cwd(), ".codex-logs/ws/app/.void/v3/d1/miniflare-D1DatabaseObject");
const d1Path = process.env.CAMPAIGNS_TEST_D1_PATH ?? join(d1Directory,
  readdirSync(d1Directory).find(file => file.endsWith(".sqlite") && file !== "metadata.sqlite") ?? "");
assert.ok(d1Path.endsWith(".sqlite"), "set CAMPAIGNS_TEST_D1_PATH or create the .codex-logs/ws D1 database");
const sqlite = new DatabaseSync(d1Path);
sqlite.exec("PRAGMA busy_timeout = 5000");
const defaultLimit = sqlite.prepare("SELECT capacity, deadline FROM campaign_limits WHERE campaign_id = ?")
  .get("default");
const defaultStatus = sqlite.prepare("SELECT status FROM campaigns WHERE id = ?").get("default").status;
const originalBuyerMode = sqlite.prepare("SELECT mode FROM buyer_settings WHERE campaign_id = ?")
  .get("default").mode;
const originalShipping = sqlite.prepare("SELECT sender FROM shipping_settings WHERE campaign_id = ?")
  .get("default");
process.on("exit", () => {
  try {
    sqlite.prepare("UPDATE campaign_limits SET capacity = ?, deadline = ? WHERE campaign_id = ?")
      .run(defaultLimit.capacity, defaultLimit.deadline, "default");
    sqlite.prepare("UPDATE campaigns SET status = ? WHERE id = ?").run(defaultStatus, "default");
    sqlite.prepare("UPDATE campaign_limits SET capacity = ?, deadline = ? WHERE campaign_id = ?")
      .run(defaultLimit.capacity, defaultLimit.deadline, id);
    sqlite.prepare("UPDATE campaigns SET status = 'closed' WHERE id = ?").run(id);
    sqlite.prepare("UPDATE buyer_settings SET mode = ? WHERE campaign_id = ?")
      .run(originalBuyerMode, "default");
    sqlite.prepare("UPDATE shipping_settings SET sender = ? WHERE campaign_id = ?")
      .run(originalShipping.sender, "default");
    sqlite.close();
  } catch { /* The test can fail before all temporary rows exist. */ }
});
sqlite.prepare("UPDATE campaign_limits SET capacity = 1000000 WHERE campaign_id = ?").run("default");
const operationalTables = ["applications", "payments", "shipments", "receipts",
  "receipt_access_tokens", "application_events", "mail_log", "bank_import_rows",
  "reminder_log", "buyer_applications"];
const operationalCounts = () => Object.fromEntries(operationalTables.map(table => [table,
  sqlite.prepare(`SELECT count(*) AS count FROM ${table}`).get().count]));
const copiedRecordsBefore = operationalCounts();
const initialPage = await (await fetch(new URL("/", base))).text();
const defaultName = initialPage.match(/<h1[^>]*>([^<]*)<\/h1>/)?.[1];
assert.ok(defaultName, "default campaign should render on / before a second campaign opens");
const form = (fields) => {
  const body = new URLSearchParams(fields);
  return fetch(new URL("/admin/campaigns", base), { method: "POST", headers, body, redirect: "manual" });
};

const missing = await fetch(new URL("/admin?c=does-not-exist", base), { headers, redirect: "manual" });
assert.equal(missing.status, 404, "unknown campaign query must return 404");

const created = await form({ operation: "create", name: `Campaign ${marker}`, id, sourceId: "default" });
assert.ok([302, 303].includes(created.status), `campaign creation failed: ${created.status}`);
assert.deepEqual(operationalCounts(), copiedRecordsBefore,
  "creating a campaign must not copy any operational records or logs");
for (const [table, query] of Object.entries({
  applications: "SELECT count(*) AS count FROM applications WHERE campaign_id = ?",
  payments: "SELECT count(*) AS count FROM payments p JOIN applications a "
    + "ON a.id = p.application_id WHERE a.campaign_id = ?",
  shipments: "SELECT count(*) AS count FROM shipments s JOIN applications a "
    + "ON a.id = s.application_id WHERE a.campaign_id = ?",
  receipts: "SELECT count(*) AS count FROM receipts WHERE campaign_id = ?",
  receipt_access_tokens: "SELECT count(*) AS count FROM receipt_access_tokens t JOIN receipts r "
    + "ON r.id = t.receipt_id WHERE r.campaign_id = ?",
  application_events: "SELECT count(*) AS count FROM application_events e JOIN applications a "
    + "ON a.id = e.application_id WHERE a.campaign_id = ?",
  bank_import_rows: "SELECT count(*) AS count FROM bank_import_rows b JOIN applications a "
    + "ON a.id = b.application_id WHERE a.campaign_id = ?",
  reminder_log: "SELECT count(*) AS count FROM reminder_log r JOIN applications a "
    + "ON a.id = r.application_id WHERE a.campaign_id = ?",
  buyer_applications: "SELECT count(*) AS count FROM buyer_applications b JOIN applications a "
    + "ON a.id = b.application_id WHERE a.campaign_id = ?",
})) {
  assert.equal(sqlite.prepare(query).get(id).count, 0, `new campaign must have no ${table}`);
}
assert.equal(sqlite.prepare("SELECT count(*) AS count FROM campaign_limits WHERE campaign_id = ?")
  .get(id).count, 1, "capacity configuration is copied but its consumed count is not");
sqlite.prepare("DELETE FROM campaign_limits WHERE campaign_id = ?").run(id);
const emptyCapacity = await form({ operation: "update", id, name: `Campaign ${marker}`, status: "closed",
  capacity: "", deadlineLocal: "" });
assert.ok([302, 303].includes(emptyCapacity.status), "missing capacity settings should be created on save");
assert.equal(sqlite.prepare("SELECT capacity FROM campaign_limits WHERE campaign_id = ?").get(id).capacity,
  Number.MAX_SAFE_INTEGER, "an empty capacity should be stored as no limit");
const unlimitedList = await fetch(new URL(`/admin?c=${id}`, base), { headers });
assert.doesNotMatch(await unlimitedList.text(), /定員 /, "no capacity should not show a numeric capacity line");
const closed = await fetch(new URL(`/c/${id}`, base));
assert.equal(closed.status, 200);
assert.match(await closed.text(), /受付は終了しました/);
const closedSubmission = await fetch(new URL(`/c/${id}`, base), {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "",
  redirect: "manual",
});
assert.equal(closedSubmission.status, 409, "closed campaign submissions must be rejected");
const unknownSubmission = await fetch(new URL("/c/not-a-campaign", base), {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "",
  redirect: "manual",
});
assert.equal(unknownSubmission.status, 404, "unknown campaign submissions must be rejected");

async function postApplication(path, label) {
  const email = `campaign-${label}-${marker}@example.test`;
  const values = new URLSearchParams({
    name: `Applicant ${label}`, email, message: `Application ${label}`,
    recipient_name: `Applicant ${label}`, recipient_kana: "テスト", postal_code: "1000001",
    phone: "0312345678", address1: "東京都", address2: "", order: `Order ${label}`,
    "cf-turnstile-response": process.env.CAMPAIGNS_TEST_SUBMISSION_TOKEN ?? "XXXX.DUMMY.TOKEN.XXXX",
  });
  const response = await fetch(new URL(path, base), {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: values, redirect: "manual",
  });
  return { email, response };
}
async function submit(path, label) {
  const { email, response } = await postApplication(path, label);
  assert.ok([302, 303].includes(response.status),
    `application ${label} failed: ${response.status} ${await response.text()}`);
  return email;
}

const emailA = await submit("/c/default", "A");
await submit("/c/default", "A-capacity-existing");
const receivedA = sqlite.prepare("SELECT count(*) AS count FROM applications WHERE campaign_id = ?")
  .get("default").count;
const capacityUpdate = await form({ operation: "update", id: "default", name: defaultName,
  status: "open", capacity: String(receivedA + 1) });
assert.ok([302, 303].includes(capacityUpdate.status), "capacity edit should save");
const deadlineUpdate = await form({ operation: "update", id: "default", name: defaultName,
  status: "open", capacity: String(receivedA + 1), deadlineLocal: "2027-01-01T12:34",
  deadlineOffset: "-540" });
assert.ok([302, 303].includes(deadlineUpdate.status), "local deadline should save");
const savedDeadline = "2027-01-01 03:34:00";
assert.equal(sqlite.prepare("SELECT deadline FROM campaign_limits WHERE campaign_id = ?")
  .get("default").deadline, savedDeadline, "local deadline must be converted to UTC on the server");
const noScriptSave = await form({ operation: "update", id: "default", name: defaultName,
  status: "open", capacity: String(receivedA + 1) });
assert.ok([302, 303].includes(noScriptSave.status));
assert.equal(sqlite.prepare("SELECT deadline FROM campaign_limits WHERE campaign_id = ?")
  .get("default").deadline, savedDeadline, "saving without JS deadline fields must preserve the deadline");
const invalidDeadline = await form({ operation: "update", id: "default", name: defaultName,
  status: "open", capacity: String(receivedA + 1), deadlineLocal: "2026-02-30T09:30",
  deadlineOffset: "-540" });
assert.equal(invalidDeadline.status, 400, "invalid local deadline must be rejected");
const capacityList = await (await fetch(new URL("/admin?c=default", base), { headers })).text();
assert.match(capacityList, new RegExp(`定員 ${receivedA + 1} 名（残り 1 名）`),
  "the application list should show the edited remaining capacity");
const smallerCapacity = await form({ operation: "update", id: "default", name: defaultName,
  status: "open", capacity: String(receivedA - 1) });
assert.equal(smallerCapacity.status, 400, "capacity below received applications should be rejected");
assert.match(await smallerCapacity.text(), /受付済み/);
assert.equal(sqlite.prepare("SELECT capacity FROM campaign_limits WHERE campaign_id = ?")
  .get("default").capacity, receivedA + 1, "rejected capacity edit must not change the saved value");
const fillsA = await postApplication("/c/default", "A-last");
assert.ok([302, 303].includes(fillsA.response.status), "the last available capacity slot should accept");
const overA = await postApplication("/c/default", "A-over");
assert.equal(overA.response.status, 409, "a full campaign must reject submissions");
const reopenA = await form({ operation: "update", id: "default", name: defaultName,
  status: "open", capacity: "1000000" });
assert.ok([302, 303].includes(reopenA.status));

const duplicate = await form({ operation: "create", name: "duplicate", id, sourceId: "default" });
assert.equal(duplicate.status, 409, "duplicate campaign IDs must be rejected");

const failedId = `fail-${marker}`;
const trigger = `campaign_copy_failure_${marker.replaceAll("-", "_")}`;
sqlite.exec(`CREATE TRIGGER ${trigger} BEFORE INSERT ON bank_transfer_settings
  WHEN NEW.campaign_id = '${failedId}' BEGIN SELECT RAISE(ABORT, 'test copy failure'); END`);
try {
  const failedCreate = await form({ operation: "create", name: "copy failure", id: failedId,
    sourceId: "default" });
  assert.equal(failedCreate.status, 500, "a failed settings copy must return an error");
  assert.equal(sqlite.prepare("SELECT count(*) AS count FROM campaigns WHERE id = ?").get(failedId).count, 0,
    "a failed settings copy must roll back its campaign row");
  for (const table of ["form_revisions", "mail_settings", "campaign_limits", "buyer_settings",
    "shipping_settings", "bank_transfer_settings", "reminder_settings", "receipt_settings"]) {
    assert.equal(sqlite.prepare(`SELECT count(*) AS count FROM ${table} WHERE campaign_id = ?`)
      .get(failedId).count, 0, `a failed settings copy must clean ${table}`);
  }
} finally {
  sqlite.exec(`DROP TRIGGER ${trigger}`);
}

const opened = await form({ operation: "update", name: `Campaign ${marker}`, id, status: "open" });
assert.ok([302, 303].includes(opened.status));
const mismatch = await fetch(new URL("/admin/campaigns?c=default", base), {
  method: "POST", headers, body: new URLSearchParams({ operation: "update", id,
    name: `Campaign ${marker}`, status: "closed" }), redirect: "manual",
});
assert.equal(mismatch.status, 409, "campaign update must reject a query/form ID mismatch");
assert.equal(sqlite.prepare("SELECT status FROM campaigns WHERE id = ?").get(id).status, "open",
  "mismatched campaign update must not change the other campaign");
const campaignAdminPage = await (await fetch(new URL(`/admin/campaigns?c=${id}`, base), { headers })).text();
assert.match(campaignAdminPage, new RegExp(`action=\\"/admin/campaigns\\?c=${id}\\"`),
  "each campaign edit form must target its own campaign ID");

sqlite.prepare("UPDATE buyer_settings SET mode = 'required' WHERE campaign_id = ?").run("default");
assert.match(await (await fetch(new URL("/c/default", base))).text(), /会員登録が必要/);
assert.doesNotMatch(await (await fetch(new URL(`/c/${id}`, base))).text(), /会員登録が必要/,
  "source buyer mode changes must not affect the copied campaign");
const changedSender = { ...JSON.parse(originalShipping.sender), name: `A 専用 ${marker}` };
sqlite.prepare("UPDATE shipping_settings SET sender = ? WHERE campaign_id = ?")
  .run(JSON.stringify(changedSender), "default");
const shippingA = await (await fetch(new URL("/admin/shipping?c=default", base), { headers })).text();
const shippingB = await (await fetch(new URL(`/admin/shipping?c=${id}`, base), { headers })).text();
assert.match(shippingA, new RegExp(`A 専用 ${marker}`));
assert.doesNotMatch(shippingB, new RegExp(`A 専用 ${marker}`),
  "source shipping sender changes must not affect the copied campaign");
sqlite.prepare("UPDATE buyer_settings SET mode = ? WHERE campaign_id = ?")
  .run(originalBuyerMode, "default");
sqlite.prepare("UPDATE shipping_settings SET sender = ? WHERE campaign_id = ?")
  .run(originalShipping.sender, "default");

const noPaymentBase = process.env.CAMPAIGNS_NO_PAYMENT_URL;
if (noPaymentBase) {
  const noPayment = await fetch(new URL("/admin/campaigns?c=default", noPaymentBase), {
    method: "POST", headers, body: new URLSearchParams({ operation: "update", id: "default",
      name: defaultName, status: "open", priceYen: "1200" }), redirect: "manual",
  });
  assert.equal(noPayment.status, 400, "price edits must be rejected when payment modules are disabled");
}
const noCapacityBase = process.env.CAMPAIGNS_NO_CAPACITY_URL;
if (noCapacityBase) {
  const noCapacityPage = await fetch(new URL("/admin/campaigns?c=default", noCapacityBase), { headers });
  assert.equal(noCapacityPage.status, 200);
  assert.doesNotMatch(await noCapacityPage.text(), /name="capacity"/,
    "capacity fields must be hidden when the module is disabled");
  const noCapacity = await fetch(new URL("/admin/campaigns?c=default", noCapacityBase), {
    method: "POST", headers, body: new URLSearchParams({ operation: "update", id: "default",
      name: "no capacity", status: "open", capacity: "2" }), redirect: "manual",
  });
  assert.equal(noCapacity.status, 400, "capacity edits must be rejected when the module is disabled");
}
const emailB = await submit(`/c/${id}`, "B");
const aCount = sqlite.prepare("SELECT count(*) AS count FROM applications WHERE campaign_id = ?")
  .get("default").count;
const bCount = sqlite.prepare("SELECT count(*) AS count FROM applications WHERE campaign_id = ?").get(id).count;
const aCapacityBeforeB = sqlite.prepare("SELECT capacity FROM campaign_limits WHERE campaign_id = ?")
  .get("default").capacity;
const editB = await form({ operation: "update", id, name: `Campaign ${marker}`, status: "open",
  capacity: String(bCount + 3) });
assert.ok([302, 303].includes(editB.status), "campaign B capacity edit should save");
assert.equal(sqlite.prepare("SELECT capacity FROM campaign_limits WHERE campaign_id = ?").get(id).capacity,
  bCount + 3, "campaign B capacity should be stored independently");
assert.equal(sqlite.prepare("SELECT capacity FROM campaign_limits WHERE campaign_id = ?")
  .get("default").capacity, aCapacityBeforeB, "campaign B edit must not change campaign A capacity");
sqlite.prepare("UPDATE campaign_limits SET capacity = ? WHERE campaign_id = ?").run(aCount, "default");
sqlite.prepare("UPDATE campaign_limits SET capacity = ? WHERE campaign_id = ?").run(bCount + 1, id);
const fullA = await postApplication("/c/default", "A-full");
assert.equal(fullA.response.status, 409, "campaign A must reject an application at its capacity boundary");
const lastB = await postApplication(`/c/${id}`, "B-last");
assert.ok([302, 303].includes(lastB.response.status), "campaign B must still accept its own last available slot");
assert.equal(sqlite.prepare("SELECT status FROM campaigns WHERE id = ?").get("default").status, "open",
  "campaign A fullness must not close campaign A while its capacity is not met");
assert.equal(sqlite.prepare("SELECT status FROM campaigns WHERE id = ?").get(id).status, "closed",
  "campaign B must close when its independent capacity is reached");
const overB = await postApplication(`/c/${id}`, "B-over");
assert.equal(overB.response.status, 409, "campaign B must reject submissions after reaching its capacity");
sqlite.prepare("UPDATE campaign_limits SET capacity = ?, deadline = ? WHERE campaign_id = ?")
  .run(defaultLimit.capacity, defaultLimit.deadline, "default");
sqlite.prepare("UPDATE campaign_limits SET capacity = ?, deadline = ? WHERE campaign_id = ?")
  .run(defaultLimit.capacity, defaultLimit.deadline, id);
sqlite.prepare("UPDATE campaigns SET status = 'open' WHERE id IN (?, ?)").run("default", id);
const copiedForm = await fetch(new URL(`/c/${id}`, base));
assert.equal(copiedForm.status, 200);
const copiedFormText = await copiedForm.text();
assert.match(copiedFormText, /お届け先の氏名/, "new campaign should inherit the published form");
assert.match(initialPage, /お届け先の氏名/, "source campaign should have the published form");
const selectedList = await fetch(new URL(`/admin?c=${id}`, base), { headers });
assert.equal(selectedList.status, 200);
const listB = await selectedList.text();
assert.match(listB, new RegExp(`Campaign ${marker}`));
const listA = await (await fetch(new URL("/admin?c=default", base), { headers })).text();
assert.match(listA, new RegExp(emailA));
assert.doesNotMatch(listA, new RegExp(emailB), "campaign A list must exclude B applications");
assert.match(listB, new RegExp(emailB));
assert.doesNotMatch(listB, new RegExp(emailA), "campaign B list must exclude A applications");

function receiptCodeFor(page, email) {
  const row = page.split("<tr>").find(item => item.includes(email));
  const code = row?.match(/[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}/)?.[0];
  assert.ok(code, `receipt code for ${email} should appear in its campaign list`);
  return code;
}
const codeA = receiptCodeFor(listA, emailA);
const codeB = receiptCodeFor(listB, emailB);
const bankCsv = [
  "取引日,入金額,振込依頼人名,残高",
  `2026-12-05,1000,${codeA.replaceAll("-", "")}ﾔﾏﾀﾞ,5000`,
  `2026-12-05,1000,${codeB.replaceAll("-", "")}ﾔﾏﾀﾞ,4000`,
].join("\n");
const bankFile = new FormData();
bankFile.set("file", new Blob([bankCsv], { type: "text/csv" }), "bank.csv");
const bankResult = await fetch(new URL("/admin/bank/import?c=default", base), {
  method: "POST", headers, body: bankFile,
});
assert.equal(bankResult.status, 200);
const bankResultText = await bankResult.text();
assert.match(bankResultText, /2件を自動反映しました/);
assert.match(bankResultText, /検証用キャンペーン/);
assert.match(bankResultText, new RegExp(`Campaign ${marker}`));

const sourceFields = presets.find(preset => preset.id === "sales")?.formFields;
assert.ok(sourceFields, "sales preset fields should be available");
const changedFields = sourceFields.map(field => field.key === "order"
  ? { ...field, label: "注文内容 A 専用" } : field);
async function updateForm(operation, payload) {
  const response = await fetch(new URL("/admin/form?c=default", base), {
    method: "POST", headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ operation, ...payload }),
  });
  assert.equal(response.status, 200, `form ${operation} failed: ${await response.text()}`);
}
async function publishFields(fields) {
  const contentHash = createHash("sha256").update(JSON.stringify(fields)).digest("hex");
  await updateForm("save", { fields });
  await updateForm("check", { result: {
    hash: contentHash, checkedAt: new Date().toISOString(), variants: [
    { width: 375, theme: "light", ok: true, problems: [] },
    { width: 375, theme: "dark", ok: true, problems: [] },
    { width: 1280, theme: "light", ok: true, problems: [] },
    { width: 1280, theme: "dark", ok: true, problems: [] },
    ],
  } });
  await updateForm("publish", {});
}
await publishFields(changedFields);
const changedAForm = await (await fetch(new URL("/", base))).text();
const unchangedBForm = await (await fetch(new URL(`/c/${id}`, base))).text();
assert.match(changedAForm, /注文内容 A 専用/);
assert.match(unchangedBForm, /ご注文内容/);
assert.doesNotMatch(unchangedBForm, /注文内容 A 専用/);
await publishFields(sourceFields);

const csvA = await (await fetch(new URL("/admin/export?c=default", base), { headers })).text();
const csvB = await (await fetch(new URL(`/admin/export?c=${id}`, base), { headers })).text();
assert.match(csvA, new RegExp(emailA));
assert.doesNotMatch(csvA, new RegExp(emailB), "campaign A CSV must exclude B applications");
assert.match(csvB, new RegExp(emailB));
assert.doesNotMatch(csvB, new RegExp(emailA), "campaign B CSV must exclude A applications");
const index = await fetch(new URL("/", base));
assert.equal(index.status, 200);
const indexText = await index.text();
assert.match(indexText, new RegExp(`/c/${id}`), "multiple open campaigns should be listed on /" );

const closeDefault = await form({ operation: "update", name: defaultName, id: "default", status: "closed" });
assert.ok([302, 303].includes(closeDefault.status));
const singleOpen = await (await fetch(new URL("/", base))).text();
assert.match(singleOpen, new RegExp(`Campaign ${marker}`), "one open campaign should own / directly");
assert.doesNotMatch(singleOpen, new RegExp(`/c/${id}`), "single campaign form should replace the index list");

const reopenDefault = await form({ operation: "update", name: defaultName, id: "default", status: "open" });
assert.ok([302, 303].includes(reopenDefault.status));

const closedAgain = await form({ operation: "update", name: `Campaign ${marker}`, id, status: "closed" });
assert.ok([302, 303].includes(closedAgain.status));
const closeDefaultAgain = await form({ operation: "update", name: defaultName, id: "default", status: "closed" });
assert.ok([302, 303].includes(closeDefaultAgain.status));
const emptyIndex = await (await fetch(new URL("/", base))).text();
assert.match(emptyIndex, /現在受け付けているものはありません/);
const restoreDefault = await form({ operation: "update", name: defaultName, id: "default", status: "open" });
assert.ok([302, 303].includes(restoreDefault.status));

console.log("campaign route and management integration checks passed");
