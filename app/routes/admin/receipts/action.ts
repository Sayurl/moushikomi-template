import { defineHandler } from "void";
import { issueInvoice, issueReceipt, regenerateReceiptToken } from "../../../src/modules/receipt";
import { receiptEnabled } from "../../../src/modules/receipt/enabled";
import { isDenied, requireBankAccess } from "../../../src/staff/authorize";

function positiveId(value: string | undefined): number | null {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** 管理画面からの発行。生トークンは発行直後のレスポンスで一度だけ返す。 */
export const POST = defineHandler(async (c) => {
  const actor = await requireBankAccess(c);
  if (isDenied(actor)) return actor;
  if (!receiptEnabled()) return new Response("Not found", { status: 404 });
  const body = await c.req.parseBody();
  const operation = String(body.operation ?? "");
  try {
    if (operation === "regenerate") {
      const id = positiveId(String(body.receiptId ?? ""));
      if (!id) return c.json({ error: "書類番号が正しくありません。" }, 400);
      const regenerated = await regenerateReceiptToken(id);
      return c.json({ ...regenerated, url: `/receipt/${regenerated.token}` });
    }
    const id = positiveId(String(body.applicationId ?? ""));
    if (!id || (operation !== "invoice" && operation !== "receipt")) {
      return c.json({ error: "発行内容が正しくありません。" }, 400);
    }
    const issued = operation === "receipt" ? await issueReceipt(id) : await issueInvoice(id);
    return c.json({
      receiptId: issued.id,
      receiptNumber: issued.receiptNumber,
      url: `/receipt/${issued.token}`,
      retentionUntil: issued.snapshot.retentionUntil,
    });
  } catch (error) {
    const code = error instanceof Error ? error.message : "RECEIPT_UNKNOWN";
    const messages: Record<string, string> = {
      RECEIPT_PAYMENT_REQUIRED:
        "入金済みの申込だけ領収書を発行できます。請求書を発行してください。",
      RECEIPT_PAYMENT_AMOUNT_MISMATCH:
        "決済金額と書類の金額が一致しません。発行を止めました。",
      RECEIPT_AMOUNT_NOT_CONFIGURED:
        "申込の代金が設定されていないため、書類を発行できません。",
      RECEIPT_PAYMENT_DATE_MISSING: "入金日が記録されていないため、領収書を発行できません。",
      RECEIPT_APPLICATION_NOT_FOUND: "申込が見つかりません。",
      RECEIPT_SETTINGS_NOT_FOUND: "領収書・請求書の設定がありません。",
    };
    return c.json({ error: messages[code] ?? "書類を発行できませんでした。" }, 409);
  }
});
