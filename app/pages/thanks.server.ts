import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { RECEIPT_CODE_PATTERN } from "../src/receipt";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler((c) => {
  const no = c.req.query("no") ?? "";
  return { receiptCode: RECEIPT_CODE_PATTERN.test(no) ? no : null };
});

export const head = defineHead(() => ({ title: "送信が完了しました" }));
