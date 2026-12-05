import { defineHandler } from "void";
import { receiptByToken } from "../../src/modules/receipt";
import { receiptEnabled } from "../../src/modules/receipt/enabled";
import { renderReceiptHtml } from "../../src/receipt";

/** 申込者向けの公開ページ。URLは生トークン、DBにはハッシュだけを保存する。 */
export const GET = defineHandler(async (c) => {
  if (!receiptEnabled()) return new Response("Not found", { status: 404 });
  const token = c.req.param("token");
  if (!token || token.length > 64) return new Response("Not found", { status: 404 });
  const receipt = await receiptByToken(token);
  if (!receipt) return new Response("Not found", { status: 404 });
  c.header("Content-Type", "text/html; charset=utf-8");
  c.header("Cache-Control", "private, no-store");
  return c.body(renderReceiptHtml({
    documentType: receipt.documentType,
    recipientName: receipt.recipientName,
    issuerName: receipt.issuerName,
    issuerAddress: receipt.issuerAddress ?? undefined,
    registrationNumber: receipt.registrationNumber,
    registrationDate: receipt.registrationDate,
    transactionDate: receipt.transactionDate,
    lines: receipt.lines,
    simplifiedInvoice: receipt.simplifiedInvoice === 1,
    amountYen: receipt.amountYen,
    taxSummaries: receipt.taxSummaries,
    qualified: receipt.qualified === 1,
    retentionUntil: receipt.retentionUntil,
    issuedAt: receipt.issuedAt,
  }, receipt.receiptNumber));
});
