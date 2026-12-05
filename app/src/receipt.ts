/** 受付番号：読み間違えにくい文字（Crockford Base32）で 8 文字、4-4 に区切る。例：K7Q2-M9XD */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const RECEIPT_CODE_PATTERN = /^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/;

export function newReceiptCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const chars = [...bytes].map((b) => ALPHABET[b & 31]);
  return `${chars.slice(0, 4).join("")}-${chars.slice(4).join("")}`;
}
