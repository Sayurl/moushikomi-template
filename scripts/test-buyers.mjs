import assert from "node:assert/strict";

const base = process.env.BUYERS_TEST_URL ?? "http://127.0.0.1:5206";
const adminKey = process.env.BUYERS_TEST_ADMIN_KEY;
const inboxAPI = process.env.BUYERS_TEST_INBOX_API ?? process.env.BUYER_MAIL_TEST_INBOX_API;
const inboxURL = process.env.BUYERS_TEST_INBOX_URL ?? process.env.BUYER_MAIL_TEST_INBOX_URL;
const inboxTokenFile = process.env.BUYERS_TEST_INBOX_TOKEN_FILE
  ?? process.env.BUYER_MAIL_TEST_INBOX_TOKEN_FILE;
if (!adminKey) {
  console.log(
    "skip: BUYERS_TEST_ADMIN_KEY が無いので buyers の結合テストを飛ばします（"
      + "開発サーバーに対して実行する）",
  );
  process.exit(0);
}

class CookieJar {
  cookies = new Map();
  async request(path, method = "GET", body, headers = {}) {
    const requestHeaders = { Origin: base, ...headers };
    if (body !== undefined && !requestHeaders["Content-Type"]) requestHeaders["Content-Type"] = "application/json";
    if (this.cookies.size) requestHeaders.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const response = await fetch(new URL(path, base), {
      method, headers: requestHeaders,
      body: body === undefined ? undefined : requestHeaders["Content-Type"] === "application/json"
        ? JSON.stringify(body) : body,
      redirect: "manual",
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0]; const index = pair.indexOf("=");
      const key = pair.slice(0, index); const value = pair.slice(index + 1);
      if (value) this.cookies.set(key, value); else this.cookies.delete(key);
    }
    const text = await response.text();
    let parsed = {};
    try { parsed = JSON.parse(text); } catch {}
    return { response, text, body: parsed };
  }
}

const inboxToken = inboxURL
  ? (await import("node:fs/promises")).readFile(inboxTokenFile, "utf8").then((value) => value.trim())
  : Promise.resolve("");

async function inboxContents() {
  if (inboxURL) {
    const token = await inboxToken;
    const listURL = new URL(inboxURL);
    listURL.searchParams.set("token", token);
    const list = await fetch(listURL).then((response) => response.text());
    const links = [...list.matchAll(/href="([^"]+)"/g)]
      .map((match) => match[1])
      .filter((href) => /\/__void\/inbox\/[^/?]+\?/.test(href));
    return Promise.all(links.map((href) => {
      const detailURL = new URL(href, listURL);
      detailURL.searchParams.set("token", token);
      return fetch(detailURL).then((response) => response.text());
    }));
  }
  const list = await fetch(inboxAPI).then((response) => response.json());
  return Promise.all((list.messages ?? []).map(async (item) => {
    const id = item.ID ?? item.Id ?? item.id;
    const detail = await fetch(new URL(`/api/v1/message/${id}`, inboxAPI)).then((response) => response.json());
    return JSON.stringify(detail);
  }));
}

async function findVerificationLink(email) {
  assert.ok(inboxAPI || inboxURL, "buyers テストにはローカル受信箱の URL が必要です");
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const message = (await inboxContents()).find((item) => (
      item.includes(email) && item.includes("メールアドレスの確認")
    ));
    const url = message?.match(/https?:[^\s"<>]+/g)?.find((item) => item.includes("verify-email"));
    if (url) return url.replaceAll("&amp;", "&");
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.fail("確認メールを受信できませんでした");
}

function assertNoSecrets(text) {
  assert.doesNotMatch(text, /"(?:password|hash|secret|token|backupCodes)"\s*:/i);
}

const marker = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
async function register(suffix) {
  const jar = new CookieJar();
  const email = `buyer-${suffix}-${marker}@example.test`;
  const result = await jar.request("/api/auth/sign-up/email", "POST", {
    name: `buyer-${suffix}`, email, password: "BuyerPass123!",
    role: "owner", banned: true, banReason: "spoofed",
  });
  assert.equal(result.response.status, 200, `signup: ${result.response.status} ${result.text}`);
  assertNoSecrets(result.text);
  assert.equal(typeof result.body.user?.createdAt, "string", "createdAt should remain a date string");
  assert.equal((await jar.request("/api/auth/get-session")).body, null);
  const verificationURL = await findVerificationLink(email);
  const link = new URL(verificationURL);
  const verified = await fetch(new URL(`${link.pathname}${link.search}`, base), {
    redirect: "manual",
  });
  assert.ok([302, 303].includes(verified.status), `verification: ${verified.status}`);
  const login = await jar.request("/api/auth/sign-in/email", "POST", {
    email, password: "BuyerPass123!",
  });
  assert.equal(login.response.status, 200, `login: ${login.response.status} ${login.text}`);
  const session = await jar.request("/api/auth/get-session");
  assert.equal(session.body.user?.role, "buyer");
  assert.equal(session.body.user?.banned, false);
  assertNoSecrets(session.text);
  return jar;
}

const adminHeaders = { Authorization: `Bearer ${adminKey}` };
const resetMode = await fetch(new URL("/admin/buyers-settings", base), {
  method: "PUT", headers: { ...adminHeaders, "Content-Type": "application/json" },
  body: JSON.stringify({ mode: "guest" }),
});
assert.equal(resetMode.status, 204);
for (const suffix of ["a", "b"]) {
  const jar = await register(suffix);
  for (const path of ["/admin", "/admin/export", "/admin/staff", "/admin/change-password"]) {
    const response = await jar.request(path, path.endsWith("change-password") ? "POST" : "GET",
      path.endsWith("change-password") ? {} : undefined);
    assert.equal(response.response.status, 403, `${path}: ${response.response.status}`);
    assert.doesNotMatch(response.text, /申込一覧|applications-|メールアドレス/);
  }
  const adminApi = [
    ["GET", "/api/auth/admin/list-users"],
    ["POST", "/api/auth/admin/set-role", { userId: "target", role: "owner" }],
    ["POST", "/api/auth/admin/update-user", { userId: "target", data: { role: "owner" } }],
    ["POST", "/api/auth/admin/ban-user", { userId: "target" }],
    ["POST", "/api/auth/admin/unban-user", { userId: "target" }],
    ["POST", "/api/auth/admin/create-user", {
      name: "target", email: `target-${suffix}-${marker}@example.test`, password: "TempPass123!",
    }],
    ["POST", "/api/auth/admin/set-user-password", { userId: "target", newPassword: "TempPass123!" }],
    ["POST", "/api/auth/admin/impersonate-user", { userId: "target" }],
    ["POST", "/api/auth/admin/remove-user", { userId: "target" }],
  ];
  for (const [method, path, body] of adminApi) {
    const result = await jar.request(path, method, body);
    assert.equal(result.response.status, 403, `${path}: ${result.response.status}`);
    assert.match(result.body.message ?? "", /この操作は管理者だけが行えます/);
    assertNoSecrets(result.text);
  }
  const beforeUpdate = await jar.request("/api/auth/get-session");
  const attemptedUpdate = await jar.request("/api/auth/update-user", "POST", {
    role: "owner", twoFactorEnabled: true,
  });
  assert.notEqual(attemptedUpdate.response.status, 500);
  const afterUpdate = await jar.request("/api/auth/get-session");
  assert.equal(afterUpdate.body.user?.role, beforeUpdate.body.user?.role);
  assert.equal(afterUpdate.body.user?.twoFactorEnabled, beforeUpdate.body.user?.twoFactorEnabled);
  assert.equal(afterUpdate.body.user?.banned, false);
  assertNoSecrets(attemptedUpdate.text);
}

const buyerA = await register("apply-a");
const buyerB = await register("apply-b");
async function apply(jar, suffix) {
  const fields = new URLSearchParams({
    name: `買い手${suffix}`, email: `apply-${suffix}-${marker}@example.test`, message: "テスト",
    recipient_name: `買い手${suffix}`, recipient_kana: "テスト",
    postal_code: "1000001", phone: "0312345678", address1: "東京都", address2: "",
    order: "テスト",
  });
  const result = await jar.request("/", "POST", fields.toString(), {
    "Content-Type": "application/x-www-form-urlencoded",
  });
  assert.ok(
    [200, 302, 303].includes(result.response.status),
    `apply ${suffix}: ${result.response.status} ${result.text}`,
  );
  const location = result.response.headers.get("location") ?? "";
  return decodeURIComponent(location.match(/[?&]no=([^&]+)/)?.[1] ?? "");
}
const receiptA = await apply(buyerA, "A");
const receiptB = await apply(buyerB, "B");
assert.ok(receiptA && receiptB && receiptA !== receiptB, "applications should receive distinct public receipt codes");
const guestReceipt = await apply(new CookieJar(), "guest");
assert.ok(guestReceipt);
const pageA = await buyerA.request("/account");
assert.match(pageA.text, new RegExp(receiptA));
assert.doesNotMatch(pageA.text, new RegExp(receiptB));
assert.doesNotMatch(pageA.text, new RegExp(guestReceipt));
assert.equal((await buyerA.request(`/account/applications/${encodeURIComponent(receiptB)}`)).response.status, 404);
assertNoSecrets(pageA.text);

const adminPage = await fetch(new URL("/admin", base), { headers: adminHeaders });
assert.equal(adminPage.status, 200);
const beforeDelete = await adminPage.text();
assert.match(beforeDelete, /会員/);
const changeMode = await fetch(new URL("/admin/buyers-settings", base), {
  method: "PUT", headers: { ...adminHeaders, "Content-Type": "application/json" },
  body: JSON.stringify({ mode: "required" }),
});
assert.equal(changeMode.status, 204);
const guestReject = await fetch(new URL("/", base), {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({
    name: "guest", email: `guest-${marker}@example.test`, message: "test",
    recipient_name: "guest", recipient_kana: "テスト", postal_code: "1000001",
    phone: "0312345678", address1: "東京都", address2: "", order: "test",
  }),
});
assert.equal(guestReject.status, 409);
assert.match(await guestReject.text(), /会員ログイン/);
const guestAdminList = await fetch(new URL("/admin", base), { headers: adminHeaders });
assert.doesNotMatch(
  await guestAdminList.text(),
  new RegExp(`"guest-${marker}@example\\.test"`),
);

const deletion = await buyerA.request("/account/delete", "POST");
assert.equal(deletion.response.status, 204);
const deletedSession = await buyerA.request("/api/auth/get-session");
assert.equal(deletedSession.body, null);
const inaccessible = await buyerA.request("/account");
assert.doesNotMatch(inaccessible.text, new RegExp(receiptA));
const afterDelete = await fetch(new URL("/admin", base), { headers: adminHeaders });
assert.equal(afterDelete.status, 200);
assert.match(await afterDelete.text(), new RegExp(receiptA));
const finalMode = await fetch(new URL("/admin/buyers-settings", base), {
  method: "PUT", headers: { ...adminHeaders, "Content-Type": "application/json" },
  body: JSON.stringify({ mode: "guest" }),
});
assert.equal(finalMode.status, 204);

console.log("buyers security and ownership checks passed");
