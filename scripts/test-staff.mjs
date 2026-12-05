import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";

class CookieJar {
  cookies = new Map();
  async request(path, method = "GET", body) {
    const headers = { "Content-Type": "application/json", Origin: base };
    if (this.cookies.size) headers.Cookie = [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; ");
    const response = await fetch(new URL(path, base), {
      method, headers, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual",
    });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";");
      const index = pair.indexOf("=");
      const key = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value) this.cookies.set(key, value);
      else this.cookies.delete(key);
    }
    const text = await response.text();
    let parsed;
    try { parsed = JSON.parse(text); } catch { parsed = {}; }
    return { response, body: parsed, text };
  }
}

const base = process.env.STAFF_TEST_URL ?? "http://127.0.0.1:5201";
const ownerKey = process.env.STAFF_TEST_ADMIN_KEY;
// 開発サーバー（ADMIN_KEY を設定し、空のローカル DB）に対して走らせる。CI では開発サーバーが無いので飛ばす
if (!ownerKey) {
  console.log("skip: STAFF_TEST_ADMIN_KEY が無いので staff の結合テストを飛ばします（開発サーバーに対して実行する）");
  process.exit(0);
}

function forbiddenOrLogin(response) {
  assert.ok([302, 303, 401, 403].includes(response.status), `expected denial, got ${response.status}`);
}

for (const path of ["/admin", "/admin/export", "/admin/users"]) {
  const response = await fetch(new URL(path, base), { redirect: "manual" });
  forbiddenOrLogin(response);
  assert.doesNotMatch(await response.text(), /applications-|メールアドレス|申込一覧/);
}

const signup = await fetch(new URL("/api/auth/sign-up/email", base), {
  method: "POST", headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "test", email: `signup-${Date.now()}@example.test`, password: "NeverUseThis123!" }),
});
assert.ok(signup.status >= 400 && signup.status < 500, `sign-up should be closed: ${signup.status}`);

if (!ownerKey) {
  console.log("staff anonymous/sign-up checks passed; set STAFF_TEST_ADMIN_KEY to run role and MFA checks");
  process.exit(0);
}

const ownerHeaders = { Authorization: `Bearer ${ownerKey}`, "Content-Type": "application/json" };
const listResponse = await fetch(new URL("/admin/staff", base), { headers: ownerHeaders });
assert.equal(listResponse.status, 200);
const listText = await listResponse.text();
assert.doesNotMatch(listText, /password|hash|secret|session.?token/i);

const marker = randomBytes(6).toString("hex");
const viewer = await createUser(`viewer-${marker}`, "viewer");
const staff = await createUser(`staff-${marker}`, "staff");
const testOwner = await createUser(`test-owner-${marker}`, "owner");
const applicationId = await createApplication(marker);

const userList = await (await fetch(new URL("/admin/staff", base), {
  headers: ownerHeaders,
})).json();
for (const user of userList.users.filter((item) => (
  item.id !== testOwner.id
  && item.name.startsWith("test-owner-")
  && item.role === "owner"
  && !item.disabled
))) {
  await ownerPost({ operation: "set-disabled", userId: user.id, disabled: true });
}
const refreshedUserList = await (await fetch(new URL("/admin/staff", base), {
  headers: ownerHeaders,
})).json();
const activeOwners = refreshedUserList.users.filter((item) => (
  item.role === "owner" && !item.disabled
));
assert.equal(activeOwners.length, 1, "run against a local test database with no other active owners");
assert.equal(activeOwners[0]?.id, testOwner.id);

const unconfiguredOwnerSession = await signInAndChangePassword(testOwner);
const baUsersResponse = await unconfiguredOwnerSession.request("/api/auth/admin/list-users");
assert.equal(baUsersResponse.response.status, 403);
assert.match(baUsersResponse.body.message ?? baUsersResponse.body.error ?? "", /2段階認証/);

for (const operation of [
  { operation: "set-disabled", userId: testOwner.id, disabled: true },
  { operation: "set-user", userId: testOwner.id, role: "viewer", permissionSetIds: [] },
]) {
  const response = await fetch(new URL("/admin/staff", base), {
    method: "POST",
    headers: ownerHeaders,
    body: JSON.stringify(operation),
  });
  const result = await response.json();
  assert.equal(response.status, 400);
  assert.match(result.error ?? "", /最後の有効な owner/);
}

const viewerSession = await enrollAndSignIn(viewer);
const staffSession = await enrollAndSignIn(staff);
assert.equal((await viewerSession.request("/admin?c=default")).response.status, 200);
assert.equal((await viewerSession.request("/admin/campaigns", "POST", {
  operation: "update", id: "default", name: "viewer attempt", status: "open", capacity: "999",
})).response.status, 403, "viewer must not edit campaign capacity");
for (const operation of [
  { operation: "create", name: "viewer campaign", sourceId: "default" },
  { operation: "update", id: "default", name: "default", status: "closed" },
]) {
  assert.equal(
    (await viewerSession.request("/admin/campaigns", "POST", operation)).response.status,
    403,
    `viewer campaign ${operation.operation} should be forbidden`,
  );
}
const denied = [
  ["GET", "/admin/export"],
  ["GET", "/admin/form"],
  ["GET", "/admin/users"],
  ["GET", "/admin/staff"],
  ["POST", "/admin?flow", { flow: "sales" }],
  ["PUT", "/admin/instance-state", { files: { "instance.json": "{}" } }],
  ["POST", "/admin?status", { id: applicationId, status: "confirmed" }],
];
for (const [method, path, body] of denied) {
  const response = await viewerSession.request(path, method, body);
  assert.equal(response.response.status, 403, `viewer ${method} ${path}`);
}

assert.equal((await staffSession.request("/admin/export")).response.status, 403);
assert.equal((await staffSession.request("/admin/form")).response.status, 403);
assert.equal((await staffSession.request("/admin/users")).response.status, 403);
assert.equal((await staffSession.request("/admin?flow", "POST", { flow: "sales" })).response.status, 403);
assert.equal(
  (await staffSession.request("/admin/instance-state", "PUT", {
    files: { "instance.json": "{}" },
  })).response.status,
  403,
);
const statusChange = await staffSession.request("/admin?status", "POST", { id: applicationId, status: "confirmed" });
assert.equal(statusChange.response.status, 200, statusChange.text);

await ownerPost({ operation: "save-set", name: `CSV-${marker}`, capabilities: ["applications.export"] });
const sets = await (await fetch(new URL("/admin/staff", base), { headers: ownerHeaders })).json();
const csvSet = sets.permissionSets.find((set) => set.name === `CSV-${marker}`);
assert.ok(csvSet);
await ownerPost({ operation: "set-user", userId: viewer.id, role: "viewer", permissionSetIds: [csvSet.id] });
assert.equal((await viewerSession.request("/admin/export")).response.status, 200);
await ownerPost({ operation: "set-user", userId: viewer.id, role: "viewer", permissionSetIds: [] });
assert.equal((await viewerSession.request("/admin/export")).response.status, 403);

// users.manage を権限セットで配られた staff は、owner に関わる操作ができない（昇格・締め出しの防止）
await ownerPost({ operation: "save-set", name: `USERS-${marker}`, capabilities: ["users.manage"] });
const usersSet = (await (await fetch(new URL("/admin/staff", base), { headers: ownerHeaders })).json())
  .permissionSets.find((set) => set.name === `USERS-${marker}`);
await ownerPost({ operation: "set-user", userId: staff.id, role: "staff", permissionSetIds: [usersSet.id] });
const ownerOps = [
  { operation: "set-user", userId: staff.id, role: "owner", permissionSetIds: [] },
  { operation: "create-user", name: "x", email: `escalate-${marker}@example.com`, role: "owner" },
  { operation: "set-disabled", userId: testOwner.id, disabled: true },
  { operation: "reset-2fa", userId: testOwner.id },
];
for (const body of ownerOps) {
  const result = await staffSession.request("/admin/staff", "POST", body);
  assert.equal(result.response.status, 403, `${body.operation}: ${result.text}`);
}
const delegated = await staffSession.request("/admin/staff", "POST", {
  operation: "create-user", name: "delegated", email: `delegated-${marker}@example.com`, role: "viewer",
});
assert.equal(delegated.response.status, 200, delegated.text);
await ownerPost({ operation: "set-user", userId: staff.id, role: "staff", permissionSetIds: [] });

await ownerPost({ operation: "set-disabled", userId: viewer.id, disabled: true });
assert.equal((await viewerSession.request("/admin")).response.status, 403);

const keyExport = await fetch(new URL("/admin/export", base), { headers: { Authorization: `Bearer ${ownerKey}` } });
assert.equal(keyExport.status, 200);
const keyHeaders = { Authorization: `Bearer ${ownerKey}` };
assert.equal((await fetch(new URL("/admin/form", base), { headers: keyHeaders })).status, 200);
assert.equal((await fetch(new URL("/admin/staff", base), { headers: keyHeaders })).status, 200);
assert.equal((await fetch(new URL("/admin/instance-state", base), { headers: keyHeaders })).status, 200);
assert.equal((await fetch(new URL("/admin?flow", base), {
  method: "POST", headers: ownerHeaders, body: JSON.stringify({ flow: "application" }),
})).status, 200);
console.log("staff authorization and MFA checks passed");

async function createUser(name, role) {
  const response = await fetch(new URL("/admin/staff", base), {
    method: "POST", headers: ownerHeaders,
    body: JSON.stringify({ operation: "create-user", name, email: `${name}@example.test`, role }),
  });
  assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(typeof result.temporaryPassword, "string");
  assert.doesNotMatch(JSON.stringify(result), /hash|secret|token/i);
  return { id: result.userId, email: `${name}@example.test`, password: result.temporaryPassword };
}

async function ownerPost(body) {
  const response = await fetch(new URL("/admin/staff", base), {
    method: "POST", headers: ownerHeaders, body: JSON.stringify(body),
  });
  assert.equal(response.status, 200, JSON.stringify(await response.json()));
  return response;
}

async function createApplication(markerValue) {
  const body = new URLSearchParams({
    name: `Staff test ${markerValue}`,
    email: `app-${markerValue}@example.test`,
    message: "staff test application",
    recipient_name: `Staff test ${markerValue}`,
    recipient_kana: "テスト",
    postal_code: "1000001",
    phone: "0312345678",
    address1: "東京都",
    address2: "",
    order: "staff test application",
  });
  const response = await fetch(new URL("/", base), {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body, redirect: "manual",
  });
  assert.ok([200, 302, 303].includes(response.status), `could not create test application: ${response.status}`);
  const page = await fetch(new URL("/admin", base), { headers: { Authorization: `Bearer ${ownerKey}` } });
  const rendered = await page.text();
  const needle = `app-${markerValue}@example.test`;
  assert.ok(rendered.includes(needle), "test application is missing from the authorized listing");
  const tbody = rendered.match(/<tbody>([\s\S]*?)<\/tbody>/)?.[1] ?? "";
  const rowCount = [...tbody.matchAll(/<tr>/g)].length;
  assert.ok(rowCount > 0, "application listing had no rows");
  return rowCount;
}

async function enrollAndSignIn(user) {
  const jar = new CookieJar();
  const login = await jar.request("/api/auth/sign-in/email", "POST", {
    email: user.email, password: user.password,
  });
  assert.equal(login.response.status, 200, login.body.message ?? login.body.error ?? "sign-in failed");
  const password = randomBytes(24).toString("base64url");
  const changed = await jar.request("/admin/change-password", "POST", {
    currentPassword: user.password, newPassword: password,
  });
  assert.equal(changed.response.status, 200);
  assert.equal((await jar.request("/admin/export")).response.status, 403);
  assert.equal((await jar.request("/admin/account/2fa")).response.status, 200);
  const setup = await jar.request("/api/auth/two-factor/enable", "POST", {
    password, method: "totp", issuer: "スタッフテスト",
  });
  assert.equal(setup.response.status, 200);
  assert.doesNotMatch(JSON.stringify(setup.body), /session.?token|password.?hash/i);
  const secret = new URL(setup.body.totpURI).searchParams.get("secret");
  assert.ok(secret);
  const verified = await jar.request("/api/auth/two-factor/verify-totp", "POST", { code: totp(secret) });
  assert.equal(verified.response.status, 200);
  await jar.request("/api/auth/sign-out", "POST", {});
  const challenge = await jar.request("/api/auth/sign-in/email", "POST", {
    email: user.email, password,
  });
  assert.equal(challenge.response.status, 200);
  assert.equal(challenge.body.twoFactorRedirect, true);
  const passed = await jar.request("/api/auth/two-factor/verify-totp", "POST", { code: totp(secret) });
  assert.equal(passed.response.status, 200);
  assert.doesNotMatch(JSON.stringify(passed.body), /session.?token|password.?hash/i);
  return jar;
}

async function signInAndChangePassword(user) {
  const jar = new CookieJar();
  const login = await jar.request("/api/auth/sign-in/email", "POST", {
    email: user.email,
    password: user.password,
  });
  assert.equal(login.response.status, 200);
  const changedPassword = randomBytes(24).toString("base64url");
  const changed = await jar.request("/admin/change-password", "POST", {
    currentPassword: user.password,
    newPassword: changedPassword,
  });
  assert.equal(changed.response.status, 200);
  return jar;
}

function totp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.toUpperCase().replace(/=+$/, "")) {
    bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  }
  const bytes = Buffer.from(bits.match(/.{8}/g).map((part) => parseInt(part, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const digest = createHmac("sha1", bytes).update(counter).digest();
  const offset = digest.at(-1) & 0x0f;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

