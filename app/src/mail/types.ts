/** 送るメール。本文はテキストのみ（取引メールなので装飾しない） */
export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  replyTo?: string;
}

/** 送信の結果。失敗は理由のコードだけを持つ（宛先や本文は持たない） */
export type MailResult = { ok: true; provider: MailProviderId } | { ok: false; provider: MailProviderId; code: string };

/**
 * メールの送り手。
 * - cloudflare：Cloudflare Email（Void の sendEmail）。送信元は void.config.ts の email.from（自分のドメインが必要）
 * - resend：外部の配信サービス（HTTP API）。API の鍵は secret の RESEND_API_KEY
 * - none：送らない（記録だけ）。送信手段がまだ無い店舗の既定
 */
export type MailProviderId = "cloudflare" | "resend" | "none";

export interface MailProvider {
  id: MailProviderId;
  send(message: MailMessage, config: { from: string | null }): Promise<MailResult>;
}

export const MAIL_PROVIDERS: MailProviderId[] = ["cloudflare", "resend", "none"];
