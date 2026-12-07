import { db, sql } from "void/db";

export type BuyerMailPurpose = "buyer-verify" | "buyer-magic-link" | "buyer-reset";
export const BUYER_MAGIC_LINK_EXPIRES_IN = 900;

export function eligibleForBuyerMagicLink(
  role: string | undefined,
  twoFactorEnabled: boolean | undefined,
): boolean {
  return role === "buyer" && twoFactorEnabled !== true;
}

const PURPOSE_LABELS: Record<BuyerMailPurpose, string> = {
  "buyer-verify": "メールアドレスの確認",
  "buyer-magic-link": "メールでログイン",
  "buyer-reset": "パスワードの再設定",
};

export function canonicalAuthURL(authURL: string, publicURL: string): string {
  const link = new URL(authURL);
  const publicAddress = new URL(publicURL);
  if (publicAddress.protocol !== "https:" && publicAddress.hostname !== "localhost") {
    throw new Error("公開 URL は https:// を指定してください。");
  }
  link.protocol = publicAddress.protocol;
  link.host = publicAddress.host;
  link.username = "";
  link.password = "";
  return link.toString();
}

export function buyerAuthMail(
  storeName: string,
  purpose: BuyerMailPurpose,
  url: string,
  expires: string,
) {
  const label = PURPOSE_LABELS[purpose];
  return {
    subject: `【${storeName}】${label}`,
    text: [
      `${storeName}の${label}のご案内です。`,
      "",
      url,
      "",
      `有効期限：${expires}`,
      "心当たりが無ければこのメールは無視してください。",
    ].join("\n"),
  };
}
export async function reserveVerificationSend(email: string): Promise<boolean> {
  const key = `buyer-verify-send:${await digest(email.trim().toLowerCase())}`;
  const now = Date.now();
  await db.run(sql`
    DELETE FROM verification WHERE identifier = ${key} AND expiresAt <= ${now}
  `);
  const result = await db.run(sql`
    INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt)
    SELECT ${crypto.randomUUID()}, ${key}, 'sent', ${now + 60000}, ${now}, ${now}
    WHERE NOT EXISTS (
      SELECT 1 FROM verification WHERE identifier = ${key} AND expiresAt > ${now}
    )
  `);
  return result.meta.changes > 0;
}

export async function recordVerificationToken(token: string): Promise<void> {
  const now = Date.now();
  await db.run(sql`
    INSERT INTO verification (id, identifier, value, expiresAt, createdAt, updatedAt)
    VALUES (
      ${crypto.randomUUID()},
      ${`buyer-verify-token:${await digest(token)}`},
      'unused',
      ${now + 86400000},
      ${now},
      ${now}
    )
  `);
}

export async function consumeVerificationToken(token: string): Promise<boolean> {
  const identifier = `buyer-verify-token:${await digest(token)}`;
  const result = await db.run(sql`
    DELETE FROM verification
    WHERE identifier = ${identifier} AND expiresAt > ${Date.now()}
  `);
  return result.meta.changes > 0;
}

async function digest(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
