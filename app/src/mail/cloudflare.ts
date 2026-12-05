import { sendEmail } from "void/email";
import type { MailMessage, MailProvider, MailResult } from "./types";

/** Cloudflare Email（Void の sendEmail）。送信元は void.config.ts の email.from が使われる */
export const cloudflareProvider: MailProvider = {
  id: "cloudflare",
  async send(message: MailMessage): Promise<MailResult> {
    try {
      const result = await sendEmail({
        to: message.to,
        subject: message.subject,
        text: message.text,
        ...(message.replyTo ? { replyTo: message.replyTo } : {}),
      });
      if (result.ok) return { ok: true, provider: "cloudflare" };
      if ("error" in result) return { ok: false, provider: "cloudflare", code: String(result.error.code) };
      const failed = result.deliveries.find((d) => !d.ok);
      return { ok: false, provider: "cloudflare", code: failed && !failed.ok ? String(failed.error.code) : "UNKNOWN" };
    } catch (error) {
      const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "UNKNOWN";
      return { ok: false, provider: "cloudflare", code };
    }
  },
};
