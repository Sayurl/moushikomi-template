import type { MailMessage, MailProvider, MailResult } from "./types";

/**
 * 外部の配信サービス（Resend の HTTP API）。fetch を差し替えられるようにして、テストで外へ出ない。
 * 別のサービスに替えるときは、同じ形の provider を足す。
 */
export function createResendProvider(apiKey: string | undefined, fetchImpl: typeof fetch = fetch): MailProvider {
  return {
    id: "resend",
    async send(message: MailMessage, config: { from: string | null }): Promise<MailResult> {
      if (!apiKey) return { ok: false, provider: "resend", code: "MISSING_API_KEY" };
      if (!config.from) return { ok: false, provider: "resend", code: "MISSING_FROM" };
      const res = await fetchImpl("https://api.resend.com/emails", {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: config.from,
          to: [message.to],
          subject: message.subject,
          text: message.text,
          ...(message.replyTo ? { reply_to: message.replyTo } : {}),
        }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => null);
      if (!res) return { ok: false, provider: "resend", code: "NETWORK" };
      if (res.ok) return { ok: true, provider: "resend" };
      return { ok: false, provider: "resend", code: `HTTP_${res.status}` };
    },
  };
}
