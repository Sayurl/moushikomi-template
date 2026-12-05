import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { RECEIPT_CODE_PATTERN } from "../src/receipt";
import { modules } from "../src/composition.generated";
import { applications } from "../src/modules/core/schema";
import { db, eq } from "void/db";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  const no = c.req.query("no") ?? "";
  const paid = c.req.query("paid");
  const [application] = RECEIPT_CODE_PATTERN.test(no)
    ? await db.select({ campaignId: applications.campaignId }).from(applications)
      .where(eq(applications.receiptCode, no)).limit(1)
    : [];
  return ({
    receiptCode: RECEIPT_CODE_PATTERN.test(no) ? no : null,
    notices: RECEIPT_CODE_PATTERN.test(no)
      && application
      ? (await Promise.all(modules.map((module) =>
        module.applicantNotice?.(application.campaignId, no) ?? Promise.resolve([]),
      ))).flat()
      : [],
    paymentMessage: paid === "1"
      ? "お支払いを受け付けました。確定までしばらくお待ちください。"
      : paid === "0"
        ? "お支払いが完了していません。お手数ですが、受付番号を添えてお問い合わせください。"
        : null,
  });
});

export const head = defineHead(() => ({ title: "送信が完了しました" }));
