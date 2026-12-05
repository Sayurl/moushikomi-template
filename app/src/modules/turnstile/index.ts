import { env } from "void/env";
import type { ServerModule, SubmissionContext } from "../server-types";
import { manifest } from "./manifest";

const CONFIGURATION_ERROR = "ボット対策の設定が完了していないため、現在受付できません。";
const MISSING_TOKEN_ERROR = "ボット対策の確認が終わっていません。少し待ってから、もう一度送信してください。";
const VERIFICATION_ERROR = "ボット対策の確認に失敗しました。ページを再読み込みして、もう一度お試しください。";
const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TOKEN_LENGTH = 2048;
const turnstileEnv = env as unknown as Partial<Record<"TURNSTILE_SITE_KEY" | "TURNSTILE_SECRET_KEY", string>>;

export async function verifySubmission({ body, ip }: SubmissionContext): Promise<string | null> {
  const siteKey = turnstileEnv.TURNSTILE_SITE_KEY;
  const secretKey = turnstileEnv.TURNSTILE_SECRET_KEY;
  if (!siteKey || !secretKey) return CONFIGURATION_ERROR;

  const token = body["cf-turnstile-response"];
  if (typeof token !== "string" || token.length === 0) return MISSING_TOKEN_ERROR;
  if (token.length > MAX_TOKEN_LENGTH) return VERIFICATION_ERROR;

  try {
    const form = new URLSearchParams({ secret: secretKey, response: token });
    if (ip) form.set("remoteip", ip);
    const response = await fetch(VERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return VERIFICATION_ERROR;

    const result: unknown = await response.json();
    if (typeof result === "object" && result !== null && "success" in result && result.success === true) return null;
    return VERIFICATION_ERROR;
  } catch {
    return VERIFICATION_ERROR;
  }
}

const turnstile: ServerModule = {
  manifest,
  publicConfig: () => ({ siteKey: turnstileEnv.TURNSTILE_SITE_KEY || null }),
  verifySubmission,
};

export default turnstile;
