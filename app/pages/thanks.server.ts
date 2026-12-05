import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { RECEIPT_CODE_PATTERN } from "../src/receipt";
import { CAMPAIGN_ID } from "../src/form/revisions";
import { modules } from "../src/composition.generated";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler((c) => {
  const no = c.req.query("no") ?? "";
  const paid = c.req.query("paid");
  return (async () => ({
    receiptCode: RECEIPT_CODE_PATTERN.test(no) ? no : null,
    notices: RECEIPT_CODE_PATTERN.test(no)
      ? (await Promise.all(modules.map((module) => module.applicantNotice?.(CAMPAIGN_ID, no) ?? Promise.resolve([])))).flat()
      : [],
    paymentMessage: paid === "1"
      ? "お支払いを受け付けました。確定までしばらくお待ちください。"
      : paid === "0"
        ? "お支払いが完了していません。お手数ですが、受付番号を添えてお問い合わせください。"
        : null,
  }))();
});

export const head = defineHead(() => ({ title: "送信が完了しました" }));
