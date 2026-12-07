import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import {
  buyerAuthMail,
  canonicalAuthURL,
  eligibleForBuyerMagicLink,
} from "../app/src/modules/buyers/auth-mail.ts";

const forged = canonicalAuthURL(
  "https://attacker.example/api/auth/verify-email?token=secret",
  "https://shop.example/",
);
assert.equal(new URL(forged).origin, "https://shop.example");
assert.equal(new URL(forged).searchParams.get("token"), "secret");
const mail = buyerAuthMail("受付", "buyer-reset", forged, "1時間");
assert.match(mail.subject, /受付/);
assert.match(mail.text, /https:\/\/shop\.example/);
assert.match(mail.text, /有効期限：1時間/);
assert.match(mail.text, /心当たりが無ければこのメールは無視してください/);
assert.equal(eligibleForBuyerMagicLink("buyer", false), true);
assert.equal(eligibleForBuyerMagicLink("buyer", true), false);
assert.equal(eligibleForBuyerMagicLink("staff", false), false);

const base = process.env.BUYER_MAIL_TEST_URL ?? "http://127.0.0.1:5212";
const inboxAPI = process.env.BUYER_MAIL_TEST_INBOX_API;
const inboxURL = process.env.BUYER_MAIL_TEST_INBOX_URL;
const adminKey = process.env.BUYER_MAIL_TEST_ADMIN_KEY;
const inboxTokenFile = process.env.BUYER_MAIL_TEST_INBOX_TOKEN_FILE;
if (!inboxAPI && !inboxURL) {
  console.log(
    "skip: BUYER_MAIL_TEST_INBOX_API または BUYER_MAIL_TEST_INBOX_URL が無いため、"
      + "buyers メールの結合テストを飛ばします（開発サーバーに対して実行する）",
  );
  process.exit(0);
}
const inboxToken = inboxURL
  ? (await import("node:fs/promises")).readFile(inboxTokenFile, "utf8").then((value) => value.trim())
  : Promise.resolve("");

class CookieJar {
  cookies = new Map();
  async request(path, method = "GET", body) {
    const headers = { Origin: base };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (this.cookies.size) {
      headers.Cookie = [...this.cookies].map(([key, value]) => `${key}=${value}`).join("; ");
    }
    const response = await fetch(new URL(path, base), {
      method, headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: "manual",
    });
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(";")[0];
      const index = pair.indexOf("=");
      const key = pair.slice(0, index);
      const value = pair.slice(index + 1);
      if (value) this.cookies.set(key, value);
      else this.cookies.delete(key);
    }
    const text = await response.text();
    let parsed = {};
    try { parsed = JSON.parse(text); } catch {}
    return { response, text, body: parsed };
  }
}

const marker = randomBytes(6).toString("hex");
const email = `buyer-${marker}@example.test`;
const initialPassword = "BuyerMailPass123!";
const changedPassword = "BuyerMailPass456!";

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
    const detail = await fetch(new URL(`/api/v1/message/${id}`, inboxAPI)).then((r) => r.json());
    return JSON.stringify(detail);
  }));
}

async function latestMail(address, subject) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const messages = await inboxContents();
    const match = messages.find((content) => content.includes(address) && content.includes(subject));
    if (match) return match;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.fail(`メールを受信できませんでした（件名: ${subject}）`);
}

async function hasMail(address, subject) {
  return (await inboxContents()).some((content) => (
    content.includes(address) && content.includes(subject)
  ));
}

async function mailCount(address, subject) {
  return (await inboxContents()).filter((content) => (
    content.includes(address) && content.includes(subject)
  )).length;
}

function totp(secret) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [...secret].map((character) => alphabet.indexOf(character).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const digest = createHmac("sha1", key).update(counter).digest();
  const offset = digest.at(-1) & 0x0f;
  const value = digest.readUInt32BE(offset) & 0x7fffffff;
  return String(value % 1000000).padStart(6, "0");
}

function extractURL(message, path) {
  const candidate = message.match(/https?:[^\s"<>]+/g)?.find((url) => url.includes(path));
  assert.ok(candidate, `メール内に ${path} の URL がありません`);
  return candidate.replaceAll("&amp;", "&");
}

const jar = new CookieJar();
const signup = await jar.request("/api/auth/sign-up/email", "POST", {
  name: "buyer-mail-test", email, password: initialPassword,
});
assert.equal(signup.response.status, 200, signup.text);
const resend = await jar.request("/api/auth/send-verification-email", "POST", {
  email, callbackURL: "/account/verified",
});
assert.equal(resend.response.status, 200);
assert.equal(resend.body.status, true);
await new Promise((resolve) => setTimeout(resolve, 600));
assert.equal(
  await mailCount(email, "メールアドレスの確認"),
  1,
  "確認メールの再送は60秒以内に抑えること",
);
const beforeVerify = await jar.request("/api/auth/sign-in/email", "POST", {
  email, password: initialPassword,
});
assert.notEqual(beforeVerify.response.status, 200, "未確認のアカウントではログインできないこと");

const verificationMessage = await latestMail(email, "メールアドレスの確認");
const verificationURL = extractURL(verificationMessage, "verify-email");
const verified = await fetch(verificationURL, { redirect: "manual" });
assert.ok([302, 303].includes(verified.status), `確認リンク: ${verified.status}`);
const reusedVerification = await fetch(verificationURL, { redirect: "manual" });
assert.ok([302, 303, 400, 401].includes(reusedVerification.status));

const signedIn = await jar.request("/api/auth/sign-in/email", "POST", {
  email, password: initialPassword,
});
assert.equal(signedIn.response.status, 200, signedIn.text);
const preResetSession = await jar.request("/api/auth/get-session");
assert.ok(preResetSession.body?.user);

const magicRequest = await jar.request("/api/auth/sign-in/magic-link", "POST", {
  email, callbackURL: "/account/magic-link", errorCallbackURL: "/account/magic-link",
});
assert.equal(magicRequest.response.status, 200, magicRequest.text);
assert.equal(magicRequest.body.status, true);
const magicMessage = await latestMail(email, "メールでログイン");
const magicURL = extractURL(magicMessage, "magic-link/verify");
const magicJar = new CookieJar();
await magicJar.request(`${new URL(magicURL).pathname}${new URL(magicURL).search}`);
assert.ok((await magicJar.request("/api/auth/get-session")).body?.user);
const replayJar = new CookieJar();
await replayJar.request(`${new URL(magicURL).pathname}${new URL(magicURL).search}`);
assert.equal((await replayJar.request("/api/auth/get-session")).body, null);

await jar.request("/api/auth/request-password-reset", "POST", {
  email, redirectTo: "/account/reset-password",
});
const resetMessage = await latestMail(email, "パスワードの再設定");
const resetURL = extractURL(resetMessage, "reset-password");
const resetResponse = await fetch(resetURL, { redirect: "manual" });
const resetTarget = new URL(resetResponse.headers.get("location"), base);
const token = resetTarget.searchParams.get("token");
assert.ok(token, "再設定画面に token が渡されること");
const reset = await jar.request("/api/auth/reset-password", "POST", {
  token, newPassword: changedPassword,
});
assert.equal(reset.response.status, 200, reset.text);
assert.equal((await jar.request("/api/auth/get-session")).body, null);
const oldLogin = await new CookieJar().request("/api/auth/sign-in/email", "POST", {
  email, password: initialPassword,
});
assert.notEqual(oldLogin.response.status, 200);
const newJar = new CookieJar();
const newLogin = await newJar.request("/api/auth/sign-in/email", "POST", {
  email, password: changedPassword,
});
assert.equal(newLogin.response.status, 200, newLogin.text);

const enableTwoFactor = await newJar.request("/api/auth/two-factor/enable", "POST", {
  password: changedPassword, method: "totp", issuer: "buyer-mail-test",
});
assert.equal(enableTwoFactor.response.status, 200, enableTwoFactor.text);
const secret = new URL(enableTwoFactor.body.totpURI).searchParams.get("secret");
assert.ok(secret);
const confirmTwoFactor = await newJar.request("/api/auth/two-factor/verify-totp", "POST", {
  code: totp(secret),
});
assert.equal(confirmTwoFactor.response.status, 200, confirmTwoFactor.text);
assert.equal((await newJar.request("/api/auth/get-session")).body.user.twoFactorEnabled, true);
const magicCount = await mailCount(email, "メールでログイン");
const twoFactorMagic = await newJar.request("/api/auth/sign-in/magic-link", "POST", { email });
const unknownMagic = await new CookieJar().request("/api/auth/sign-in/magic-link", "POST", {
  email: `unknown-mfa-${marker}@example.test`,
});
assert.equal(twoFactorMagic.response.status, unknownMagic.response.status);
assert.equal(twoFactorMagic.body.status, unknownMagic.body.status);
await new Promise((resolve) => setTimeout(resolve, 700));
assert.equal(await mailCount(email, "メールでログイン"), magicCount);

for (const [path, body] of [
  ["/api/auth/send-verification-email", { email }],
  ["/api/auth/sign-in/magic-link", { email }],
  ["/api/auth/request-password-reset", { email }],
]) {
  const unknown = `missing-${marker}@example.test`;
  const knownResult = await new CookieJar().request(path, "POST", body);
  const unknownResult = await new CookieJar().request(path, "POST", { email: unknown });
  assert.equal(knownResult.response.status, unknownResult.response.status, path);
  assert.equal(knownResult.body.message, unknownResult.body.message, path);
}

if (adminKey) {
  const internalEmail = `staff-${marker}@example.test`;
  const created = await fetch(new URL("/admin/staff", base), {
    method: "POST",
    headers: { Authorization: `Bearer ${adminKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      operation: "create-user", name: "buyer-mail-test-staff", email: internalEmail, role: "staff",
    }),
  });
  assert.equal(created.status, 200, "内部ユーザーを作成できること");
  const internalMagic = await new CookieJar().request("/api/auth/sign-in/magic-link", "POST", {
    email: internalEmail,
  });
  const unknownMagic = await new CookieJar().request("/api/auth/sign-in/magic-link", "POST", {
    email: `unknown-${marker}@example.test`,
  });
  assert.equal(internalMagic.response.status, unknownMagic.response.status);
  assert.equal(internalMagic.body.status, unknownMagic.body.status);
  const internalReset = await new CookieJar().request("/api/auth/request-password-reset", "POST", {
    email: internalEmail,
  });
  const unknownReset = await new CookieJar().request("/api/auth/request-password-reset", "POST", {
    email: `unknown-${marker}@example.test`,
  });
  assert.equal(internalReset.response.status, unknownReset.response.status);
  assert.equal(internalReset.body.message, unknownReset.body.message);
  await new Promise((resolve) => setTimeout(resolve, 700));
  assert.equal(await hasMail(internalEmail, "メールでログイン"), false);
  assert.equal(await hasMail(internalEmail, "パスワードの再設定"), false);
}

const logFile = process.env.BUYER_MAIL_TEST_LOG_FILE;
if (logFile) {
  const { readFile } = await import("node:fs/promises");
  const logs = await readFile(logFile, "utf8");
  assert.doesNotMatch(logs, new RegExp(email, "i"));
  assert.doesNotMatch(logs, new RegExp(token, "i"));
}

console.log("buyer mail verification, magic-link, reset, and enumeration checks passed");
