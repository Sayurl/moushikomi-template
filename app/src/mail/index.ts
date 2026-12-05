import { mailLog } from "@schema";
import { db } from "void/db";
import { env } from "void/env";
import { cloudflareProvider } from "./cloudflare";
import { createResendProvider } from "./resend";
import type { MailMessage, MailProvider, MailProviderId, MailResult } from "./types";

export type { MailMessage, MailProviderId, MailResult } from "./types";
export { MAIL_PROVIDERS } from "./types";

function provider(id: MailProviderId): MailProvider | null {
  if (id === "cloudflare") return cloudflareProvider;
  if (id === "resend") return createResendProvider((env as Record<string, string | undefined>).RESEND_API_KEY);
  return null;
}

/** 宛先はドメインだけを記録する（個人情報を最小化） */
function recipientDomain(address: string): string {
  const at = address.lastIndexOf("@");
  return at >= 0 ? address.slice(at + 1).toLowerCase().slice(0, 253) : "";
}

/**
 * メールを送る。送り手は店舗の設定（D1）で選ぶ。結果は mail_log に、本文と宛先を除いて記録する。
 * 例外は投げない（呼び出し側の受付などを壊さない）。
 */
export async function sendMail(
  message: MailMessage,
  options: { provider: MailProviderId; from: string | null; purpose: string },
): Promise<MailResult> {
  const p = provider(options.provider);
  const result: MailResult = p ? await p.send(message, { from: options.from }) : { ok: false, provider: "none", code: "NOT_CONFIGURED" };
  try {
    await db.insert(mailLog).values({
      purpose: options.purpose.slice(0, 40),
      provider: result.provider,
      recipientDomain: recipientDomain(message.to),
      subject: message.subject.slice(0, 200),
      ok: result.ok ? 1 : 0,
      errorCode: result.ok ? null : result.code.slice(0, 80),
    });
  } catch (error) {
    console.error("[mail] log failed", error instanceof Error ? error.name : "UNKNOWN");
  }
  if (!result.ok) console.error("[mail] send failed", result.provider, result.code);
  return result;
}
