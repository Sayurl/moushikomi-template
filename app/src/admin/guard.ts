const SESSION_COOKIE = "admin_session";
const SESSION_PREFIX = "moushikomi-admin-session:v1:";
const SESSION_MAX_AGE = 30 * 24 * 60 * 60;

type JwtPayload = {
  aud?: string | string[];
  iss?: string;
  exp?: number;
  nbf?: number;
};

type Jwks = { keys?: JsonWebKey[] };

export type AdminProtection =
  | { mode: "access"; teamDomain: string; audience: string }
  | { mode: "key"; adminKey: string }
  | { mode: "invalid-key" }
  | { mode: "development-bypass" }
  | { mode: "unconfigured" };

let cachedJwks: { url: string; expiresAt: number; keys: JsonWebKey[] } | undefined;

export function isAdminPath(path: string): boolean {
  return path === "/admin" || path.startsWith("/admin/");
}

export function selectAdminProtection(options: {
  teamDomain?: string;
  audience?: string;
  adminKey?: string;
  development: boolean;
}): AdminProtection {
  if (options.teamDomain && options.audience) {
    return { mode: "access", teamDomain: options.teamDomain, audience: options.audience };
  }
  if (options.adminKey) {
    return options.adminKey.length >= 32 ? { mode: "key", adminKey: options.adminKey } : { mode: "invalid-key" };
  }
  return options.development ? { mode: "development-bypass" } : { mode: "unconfigured" };
}

export function constantTimeEqual(left: string, right: string): boolean {
  const a = new TextEncoder().encode(left);
  const b = new TextEncoder().encode(right);
  let diff = a.length ^ b.length;
  const length = Math.max(a.length, b.length);
  for (let i = 0; i < length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value: string): Uint8Array {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - (base64.length % 4)) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function hmac(keyText: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(keyText),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}

export async function createSessionValue(adminKey: string, issuedAt: number): Promise<string> {
  const signature = await hmac(adminKey, `${SESSION_PREFIX}${issuedAt}`);
  return `${issuedAt}.${base64UrlEncode(signature)}`;
}

export async function verifySessionValue(
  adminKey: string,
  value: string | undefined,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  if (!value) return false;
  const separator = value.indexOf(".");
  if (separator <= 0 || separator !== value.lastIndexOf(".")) return false;
  const issuedText = value.slice(0, separator);
  if (!/^\d+$/.test(issuedText)) return false;
  const issuedAt = Number(issuedText);
  if (!Number.isSafeInteger(issuedAt) || issuedAt > nowSeconds || nowSeconds - issuedAt > SESSION_MAX_AGE) return false;
  const expected = await createSessionValue(adminKey, issuedAt);
  return constantTimeEqual(value.slice(separator + 1), expected.slice(separator + 1));
}

export function readCookie(cookieHeader: string | null, name = SESSION_COOKIE): string | undefined {
  if (!cookieHeader) return undefined;
  for (const part of cookieHeader.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    return part.slice(separator + 1).trim();
  }
  return undefined;
}

export function sessionCookie(value: string, secure: boolean): string {
  return `${SESSION_COOKIE}=${value}; HttpOnly; SameSite=Strict; Path=/admin; Max-Age=${SESSION_MAX_AGE}${secure ? "; Secure" : ""}`;
}

/** 不明な kid による取り直しの最短間隔。外から送られた JWT で毎回外向きの取得を起こさせない */
const FORCED_REFRESH_INTERVAL_MS = 60 * 1000;
let lastForcedRefreshAt = 0;

async function getJwks(url: string, forceRefresh = false): Promise<JsonWebKey[]> {
  const now = Date.now();
  if (forceRefresh && cachedJwks?.url === url && now - lastForcedRefreshAt < FORCED_REFRESH_INTERVAL_MS) return cachedJwks.keys;
  if (forceRefresh) lastForcedRefreshAt = now;
  if (!forceRefresh && cachedJwks?.url === url && cachedJwks.expiresAt > now) return cachedJwks.keys;
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("Access JWKS request failed");
  const body = (await response.json()) as Jwks;
  if (!Array.isArray(body.keys)) throw new Error("Access JWKS response was invalid");
  cachedJwks = { url, keys: body.keys, expiresAt: now + 60 * 60 * 1000 };
  return body.keys;
}

export async function verifyAccessJwt(
  token: string,
  teamDomain: string,
  audience: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  try {
    const domain = teamDomain.replace(/^https?:\/\//, "").replace(/\/$/, "");
    const issuer = `https://${domain}`;
    const jwksUrl = `${issuer}/cdn-cgi/access/certs`;
    const segments = token.split(".");
    if (segments.length !== 3) return false;
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(segments[0]))) as { alg?: string; kid?: string };
    const payload = JSON.parse(new TextDecoder().decode(base64UrlDecode(segments[1]))) as JwtPayload;
    if (header.alg !== "RS256" || !header.kid) return false;

    let keys = await getJwks(jwksUrl);
    let jwk = keys.find((key) => (key as JsonWebKey & { kid?: string }).kid === header.kid);
    if (!jwk) {
      keys = await getJwks(jwksUrl, true);
      jwk = keys.find((key) => (key as JsonWebKey & { kid?: string }).kid === header.kid);
    }
    if (!jwk) return false;
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
    const signedData = new TextEncoder().encode(`${segments[0]}.${segments[1]}`);
    const signature = Uint8Array.from(base64UrlDecode(segments[2]));
    const validSignature = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature.buffer as ArrayBuffer, signedData);
    const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    return validSignature
      && payload.iss === issuer
      && aud.includes(audience)
      && typeof payload.exp === "number"
      && payload.exp > nowSeconds
      && (payload.nbf === undefined || (typeof payload.nbf === "number" && payload.nbf <= nowSeconds));
  } catch {
    return false;
  }
}

export function forbiddenPage(kind: "key" | "access" | "unconfigured"): string {
  if (kind === "access") {
    return "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>管理画面を開けません</title></head><body><main><h1>管理画面を開けません</h1><p>管理画面を開くには、管理者として登録されたアカウントでのログインが必要です。ログインし直しても開けない場合は、店舗の管理者に登録を確認してください。</p></main></body></html>";
  }
  if (kind === "key") {
    return "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>管理画面を開けません</title></head><body><main><h1>管理画面を開けません</h1><p>管理画面を開くには、セットアップのときに表示された管理画面用のリンクを使ってください。リンクをなくした場合は、セットアップの画面で「管理画面のリンクを作り直す」を押すと、新しいリンクが発行されます。</p></main></body></html>";
  }
  return "<!doctype html><html lang=\"ja\"><head><meta charset=\"utf-8\"><meta name=\"robots\" content=\"noindex\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><title>管理画面の保護が設定されていません</title></head><body><main><h1>管理画面の保護が設定されていません</h1><p>安全のため、管理画面を閉じています。セットアップをやり直して、管理画面の保護を設定してください。</p></main></body></html>";
}
