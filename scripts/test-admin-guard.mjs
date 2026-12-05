import assert from "node:assert/strict";
import { generateKeyPairSync, sign } from "node:crypto";
import {
  constantTimeEqual,
  createSessionValue,
  isAdminPath,
  selectAdminProtection,
  verifyAccessJwt,
  verifySessionValue,
} from "../app/src/admin/guard.ts";

const now = Math.floor(Date.now() / 1000);
const adminKey = "0123456789abcdef0123456789abcdef";
const nextAdminKey = "abcdef0123456789abcdef0123456789";
assert.equal(isAdminPath("/admin"), true);
assert.equal(isAdminPath("/admin/export"), true);
assert.equal(isAdminPath("/administrator"), false);
assert.equal(selectAdminProtection({ development: false }).mode, "unconfigured");
assert.equal(selectAdminProtection({ development: true }).mode, "development-bypass");
assert.equal(selectAdminProtection({ adminKey: "too-short", development: false }).mode, "invalid-key");
assert.equal(selectAdminProtection({ teamDomain: "team.example", audience: "aud", adminKey, development: false }).mode, "access");
assert.equal(constantTimeEqual(adminKey, adminKey), true);
assert.equal(constantTimeEqual(adminKey, nextAdminKey), false);

const session = await createSessionValue(adminKey, now);
assert.equal(await verifySessionValue(adminKey, session, now), true);
assert.equal(await verifySessionValue(nextAdminKey, session, now), false);
assert.equal(await verifySessionValue(adminKey, `${session}x`, now), false);
assert.equal(await verifySessionValue(adminKey, await createSessionValue(adminKey, now - 31 * 86400), now), false);
assert.equal(await verifySessionValue(adminKey, await createSessionValue(adminKey, now + 1), now), false);

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" });
jwk.kid = "local-test-key";
jwk.alg = "RS256";
jwk.use = "sig";
let fetchCount = 0;
globalThis.fetch = async (url) => {
  assert.equal(url, "https://local-team.example/cdn-cgi/access/certs");
  fetchCount++;
  return Response.json({ keys: [jwk] });
};

function jwt(payload, key = privateKey, kid = "local-test-key") {
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const encodedHeader = encode({ alg: "RS256", kid });
  const encodedPayload = encode(payload);
  const input = `${encodedHeader}.${encodedPayload}`;
  const signature = sign("RSA-SHA256", Buffer.from(input), key).toString("base64url");
  return `${input}.${signature}`;
}

const claims = { iss: "https://local-team.example", aud: ["expected-aud"], exp: now + 300, nbf: now - 5 };
assert.equal(await verifyAccessJwt(jwt(claims), "local-team.example", "expected-aud", now), true);
assert.equal(await verifyAccessJwt(jwt({ ...claims, aud: "other-aud" }), "local-team.example", "expected-aud", now), false);
assert.equal(await verifyAccessJwt(jwt({ ...claims, exp: now - 1 }), "local-team.example", "expected-aud", now), false);
// 署名の途中の1文字を変える（末尾の文字は base64url のパディングビットを含み、変えても復号結果が同じになりうる）
const tamperSignature = (token) => {
  const [h, p, sig] = token.split(".");
  const i = Math.floor(sig.length / 2);
  return `${h}.${p}.${sig.slice(0, i)}${sig[i] === "A" ? "B" : "A"}${sig.slice(i + 1)}`;
};
assert.equal(await verifyAccessJwt(tamperSignature(jwt(claims)), "local-team.example", "expected-aud", now), false);
assert.equal(fetchCount, 1, "JWKS should be cached between requests");
const refreshedJwk = { ...jwk, kid: "rotated-test-key" };
globalThis.fetch = async () => {
  fetchCount++;
  return Response.json({ keys: [refreshedJwk] });
};
assert.equal(await verifyAccessJwt(jwt(claims, privateKey, "rotated-test-key"), "local-team.example", "expected-aud", now), true);
assert.equal(fetchCount, 2, "an unknown kid should trigger one JWKS refresh");

console.log("admin guard unit checks passed");
