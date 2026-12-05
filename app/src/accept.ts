import { db, sql } from "void/db";
import { getSession } from "void/auth";
import { modules } from "./composition.generated";
import type { AcceptedApplication } from "./modules/server-types";
import { newReceiptCode } from "./receipt";

export type AcceptResult = { ok: true; receiptCode: string; redirectTo?: string } | { ok: false; reason: string };

/**
 * 申込を1件受け付ける。
 * 1. 各モジュールの送信検証（bot 対策など）
 * 2. 受付条件（キャンペーンが open であること＋各モジュールのガード）と INSERT を1文で実行
 *    → 条件の確認と登録の間に別の申込が割り込まない
 * 3. 受付後の処理（失敗しても受付は取り消さない）
 */
export async function acceptApplication(
  campaignId: string,
  email: string,
  payload: Record<string, string>,
  submission: {
    body: Record<string, unknown>; ip: string | null; origin: string; campaignId?: string; userId?: string;
  },
): Promise<AcceptResult> {
  const session = getSession();
  const buyerUser = session?.user as (
    NonNullable<typeof session>['user'] & { role?: string; banned?: boolean }
  ) | undefined;
  const userId = buyerUser?.role === "buyer" && !buyerUser.banned ? buyerUser.id : undefined;
  const context = { ...submission, campaignId, ...(userId ? { userId } : {}) };
  for (const m of modules) {
    const reason = await m.verifySubmission?.(context);
    if (reason) return { ok: false, reason };
  }

  const guards = [
    sql`exists (select 1 from campaigns where id = ${campaignId} and status = 'open')`,
    ...modules.flatMap((m) => m.acceptGuards?.(campaignId) ?? []),
  ];
  const receiptCode = newReceiptCode();
  const rows = await db.all<{ id: number }>(sql`
    insert into applications (receipt_code, campaign_id, payload, status, email)
    select ${receiptCode}, ${campaignId}, ${JSON.stringify(payload)}, 'received', ${email}
    where ${sql.join(guards, sql` and `)}
    returning id`);

  if (rows.length === 0) {
    for (const m of modules) {
      const reason = await m.explainRejection?.(campaignId);
      if (reason) return { ok: false, reason };
    }
    return { ok: false, reason: "現在この申込は受け付けていません。" };
  }

  const accepted: AcceptedApplication = {
    campaignId, applicationId: rows[0].id, receiptCode, email, payload, origin: submission.origin,
    ...(userId ? { userId } : {}),
  };
  for (const m of modules) {
    try {
      await m.afterAccept?.(accepted);
    } catch (error) {
      console.error(`[${m.manifest.id}] afterAccept failed`, error instanceof Error ? error.name : "UNKNOWN");
    }
  }
  let redirectTo: string | undefined;
  for (const m of modules) {
    try {
      const url = await m.paymentRedirect?.(accepted, { origin: submission.origin });
      if (url) {
        redirectTo = url;
        break;
      }
    } catch (error) {
      console.error(`[${m.manifest.id}] paymentRedirect failed`, error instanceof Error ? error.name : "UNKNOWN");
    }
  }
  return { ok: true, receiptCode, ...(redirectTo ? { redirectTo } : {}) };
}

/** フォームと管理画面に出す補足 */
export async function describeCampaign(campaignId: string): Promise<string[]> {
  const lines: string[] = [];
  for (const m of modules) lines.push(...((await m.describe?.(campaignId)) ?? []));
  return lines;
}

/** フォームのクライアント部品に渡す公開設定 */
export function publicModuleConfig(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const m of modules) if (m.publicConfig) out[m.manifest.id] = m.publicConfig();
  return out;
}
