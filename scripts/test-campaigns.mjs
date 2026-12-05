import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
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

async function submit(path, label) {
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
  assert.ok([302, 303].includes(response.status), `application ${label} failed: ${response.status}`);
  return email;
}

const emailA = await submit("/", "A");

const duplicate = await form({ operation: "create", name: "duplicate", id, sourceId: "default" });
assert.equal(duplicate.status, 409, "duplicate campaign IDs must be rejected");

const opened = await form({ operation: "update", name: `Campaign ${marker}`, id, status: "open" });
assert.ok([302, 303].includes(opened.status));
const emailB = await submit(`/c/${id}`, "B");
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
