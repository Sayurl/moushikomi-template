// メール送り手（外部配信サービス）の単体テスト。fetch を差し替え、外へは出ない
import assert from "node:assert/strict";
import { createResendProvider } from "../app/src/mail/resend.ts";

const calls = [];
const fakeFetch = (status) => async (url, init) => {
  calls.push({ url, init });
  return new Response("{}", { status });
};
const msg = { to: "buyer@example.com", subject: "件名", text: "本文", replyTo: "shop@example.com" };

// 鍵が無い・送信元が無いときは、通信せずに理由を返す
assert.deepEqual(await createResendProvider(undefined, fakeFetch(200)).send(msg, { from: "a@b.c" }), { ok: false, provider: "resend", code: "MISSING_API_KEY" });
assert.deepEqual(await createResendProvider("k", fakeFetch(200)).send(msg, { from: null }), { ok: false, provider: "resend", code: "MISSING_FROM" });
assert.equal(calls.length, 0);

// 成功：API の形（宛先・件名・本文・返信先・鍵）
assert.deepEqual(await createResendProvider("re_test", fakeFetch(200)).send(msg, { from: "Shop <info@mail.example.com>" }), { ok: true, provider: "resend" });
const sent = calls.at(-1);
assert.equal(sent.url, "https://api.resend.com/emails");
assert.equal(sent.init.headers.Authorization, "Bearer re_test");
assert.deepEqual(JSON.parse(sent.init.body), { from: "Shop <info@mail.example.com>", to: ["buyer@example.com"], subject: "件名", text: "本文", reply_to: "shop@example.com" });

// 失敗：HTTP の状態をコードにする。通信失敗は NETWORK
assert.deepEqual(await createResendProvider("k", fakeFetch(422)).send(msg, { from: "a@b.c" }), { ok: false, provider: "resend", code: "HTTP_422" });
assert.deepEqual(await createResendProvider("k", async () => { throw new Error("down"); }).send(msg, { from: "a@b.c" }), { ok: false, provider: "resend", code: "NETWORK" });

console.log("mail provider checks passed");
