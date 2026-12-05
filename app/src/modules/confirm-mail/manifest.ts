import type { ModuleManifest } from "../types";

export const manifest: ModuleManifest = {
  id: "confirm-mail",
  label: "受付完了メール",
  description: "申込者に、受付番号つきの受付完了メールを自動で送ります（送信できるドメインか、メール配信サービスが必要です）。",
  inputs: [
    {
      key: "mailProvider",
      label: "メールの送り方",
      type: "select",
      required: true,
      defaultValue: "cloudflare",
      options: [
        { value: "cloudflare", label: "Cloudflare から送る（Cloudflare に追加した自分のドメインが必要）" },
        { value: "resend", label: "メール配信サービス（Resend）から送る（API キーが必要）" },
      ],
      help: "どちらも、送信元に使えるドメインが必要です",
    },
    {
      key: "mailFrom",
      label: "送信元のメールアドレス",
      type: "email",
      required: true,
      help: "お持ちのドメインのアドレス（例：info@mail.example.com）。このアドレスから受付完了メールが届きます",
    },
    {
      key: "mailReplyTo",
      label: "返信先のメールアドレス",
      type: "email",
      required: false,
      help: "申込者が返信したときの宛先。空欄なら返信を受け付けない旨をメールに書きます",
    },
  ],
  env: [
    {
      key: "RESEND_API_KEY",
      secret: true,
      help: "メール配信サービス（Resend）の API キー",
      wizard: {
        label: "メール配信サービスの API キー",
        help: "「メール配信サービスから送る」を選んだときだけ入れてください",
        required: false,
      },
    },
  ],
  // Cloudflare から送るときだけ、Void のメール設定（送信元ドメイン）を入れる。外部サービスのときに入れると、
  // 公開時に Cloudflare 側のメール設定を始めてしまう
  voidConfig: (inputs) => (inputs.mailProvider === "cloudflare" ? { email: { from: inputs.mailFrom } } : {}),
  seed: (inputs, quote) => [
    // 背骨の mail_settings は他のモジュールも使うので、行があれば上書きする（INSERT OR REPLACE は Void が
    // 破壊的なマイグレーションとして止めるため、ON CONFLICT の upsert にする）
    `INSERT INTO mail_settings (campaign_id, reply_to, provider, mail_from) VALUES ('default', ${quote(inputs.mailReplyTo || null)}, ${quote(inputs.mailProvider || "cloudflare")}, ${quote(inputs.mailFrom || null)}) ON CONFLICT(campaign_id) DO UPDATE SET reply_to = excluded.reply_to, provider = excluded.provider, mail_from = excluded.mail_from WHERE mail_settings.campaign_id = excluded.campaign_id;`,
  ],
};
