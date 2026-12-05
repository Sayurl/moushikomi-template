import { instanceState } from "@schema";
import { defineHandler } from "void";
import { db } from "void/db";
import { validateStateFiles } from "../../src/admin/instance-state";
import { isDenied, requireCapability } from "../../src/staff/authorize";

const NO_STORE = { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" };

/** GET /admin/instance-state → 預かっている店舗の状態（管理画面と同じ保護の下） */
export const GET = defineHandler(async (c) => {
  const actor = await requireCapability(c, "settings.manage");
  if (isDenied(actor)) return actor;
  const rows = await db.select().from(instanceState);
  const files = Object.fromEntries(rows.map((r) => [r.path, r.content]));
  const updatedAt = rows.reduce((max, r) => (r.updatedAt > max ? r.updatedAt : max), "");
  return new Response(JSON.stringify({ files, updatedAt: updatedAt || null }), {
    headers: { "Content-Type": "application/json; charset=utf-8", ...NO_STORE },
  });
});

/** PUT /admin/instance-state ← 状態一式を置き換える（ウィザードが公開のたびに送る） */
export const PUT = defineHandler(async (c) => {
  const actor = await requireCapability(c, "settings.manage");
  if (isDenied(actor)) return actor;
  const body = await c.req.json().catch(() => null);
  const checked = validateStateFiles(body?.files);
  if (!checked.ok) {
    return new Response(JSON.stringify({ error: checked.error }), {
      status: 400,
      headers: { "Content-Type": "application/json", ...NO_STORE },
    });
  }
  // 置き換えは1回のバッチ（トランザクション）で行い、途中の状態を残さない
  await db.batch([
    db.delete(instanceState),
    ...Object.entries(checked.files).map(([path, content]) => db.insert(instanceState).values({ path, content })),
  ] as unknown as Parameters<typeof db.batch>[0]);
  return new Response(JSON.stringify({ ok: true, files: Object.keys(checked.files).length }), {
    headers: { "Content-Type": "application/json; charset=utf-8", ...NO_STORE },
  });
});
