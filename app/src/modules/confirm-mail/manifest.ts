import type { ModuleManifest } from "../types";

export const manifest: ModuleManifest = {
  id: "confirm-mail",
  label: "受付完了メール",
  description: "申込者に、受付番号つきの受付完了メールを自動で送ります（お持ちのドメインが必要です）。",
  inputs: [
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
  voidConfig: (inputs) => ({ email: { from: inputs.mailFrom } }),
  seed: (inputs, quote) => [
    `INSERT INTO mail_settings (campaign_id, reply_to) VALUES ('default', ${quote(inputs.mailReplyTo || null)});`,
  ],
};
