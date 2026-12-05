import { applicationEvents, applications, campaigns } from "@schema";
import { and, db, eq } from "void/db";
import { modules } from "../composition.generated";
import { canTransition, parseFlow, type Status } from "./flow";

/** キャンペーンの状態の流れ */
export async function campaignFlow(campaignId: string): Promise<Status[]> {
  const [row] = await db.select({ statusFlow: campaigns.statusFlow }).from(campaigns).where(eq(campaigns.id, campaignId));
  return parseFlow(row?.statusFlow);
}

/**
 * 申込の状態を変える。流れで許されない遷移は理由を返す。
 * 変更と監査ログは1回のバッチで書き、その後でモジュールのフックを呼ぶ（フックの失敗は変更を取り消さない）。
 */
export async function changeStatus(
  campaignId: string,
  applicationId: number,
  to: string,
  actor: string,
  context: { origin?: string } = {},
): Promise<{ ok: true } | { ok: false; error: string }> {
  const [app] = await db
    .select({ status: applications.status, campaignId: applications.campaignId })
    .from(applications)
    .where(eq(applications.id, applicationId));
  if (!app) return { ok: false, error: "申込が見つかりません" };
  campaignId = app.campaignId;
  const allowed = canTransition(await campaignFlow(campaignId), app.status, to);
  if (!allowed.ok) return allowed;

  await db.batch([
    db
      .update(applications)
      .set({ status: to })
      .where(and(eq(applications.id, applicationId), eq(applications.status, app.status))),
    db.insert(applicationEvents).values({ applicationId, kind: "status", fromValue: app.status, toValue: to, actor }),
  ]);

  for (const m of modules) {
    try {
      await m.onStatusChange?.({ campaignId, applicationId, from: app.status, to, ...context });
    } catch (error) {
      console.error(`[${m.manifest.id}] onStatusChange failed`, error instanceof Error ? error.name : "UNKNOWN");
    }
  }
  return { ok: true };
}
