import { db, sql } from "void/db";
import { modules } from "./composition.generated";

export type AcceptResult = { ok: true } | { ok: false; reason: string };

/**
 * 申込を1件受け付ける。
 * 受付条件（キャンペーンが open であること＋各モジュールのガード）と INSERT を1文で実行するので、
 * 条件の確認と登録の間に別の申込が割り込まない。
 */
export async function acceptApplication(
  campaignId: string,
  email: string,
  payload: Record<string, string>,
): Promise<AcceptResult> {
  const guards = [
    sql`exists (select 1 from campaigns where id = ${campaignId} and status = 'open')`,
    ...modules.flatMap((m) => m.acceptGuards?.(campaignId) ?? []),
  ];
  const result = await db.run(sql`
    insert into applications (campaign_id, payload, status, email)
    select ${campaignId}, ${JSON.stringify(payload)}, 'received', ${email}
    where ${sql.join(guards, sql` and `)}`);

  if (result.meta.changes === 0) {
    for (const m of modules) {
      const reason = await m.explainRejection?.(campaignId);
      if (reason) return { ok: false, reason };
    }
    return { ok: false, reason: "現在この申込は受け付けていません。" };
  }
  for (const m of modules) await m.afterAccept?.(campaignId);
  return { ok: true };
}

/** フォームと管理画面に出す補足 */
export async function describeCampaign(campaignId: string): Promise<string[]> {
  const lines: string[] = [];
  for (const m of modules) lines.push(...((await m.describe?.(campaignId)) ?? []));
  return lines;
}
