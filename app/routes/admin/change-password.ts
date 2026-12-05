import { defineHandler } from "void";
import { getAuth } from "void/auth";
import { resolveActor } from "../../src/staff/authorize";

export const POST = defineHandler(async (c) => {
  const actor = await resolveActor(c);
  if (!actor || actor.kind !== "user") return c.text("ログインしてください。", 403);
  const body = await c.req.json().catch(() => null) as { currentPassword?: unknown; newPassword?: unknown } | null;
  if (
    typeof body?.currentPassword !== "string"
    || typeof body.newPassword !== "string"
    || body.newPassword.length < 12
  ) {
    return c.text("新しいパスワードは12文字以上にしてください。", 400);
  }
  const auth = await getAuth(c);
  const context = await auth.$context;
  try {
    await auth.api.changePassword({
      body: { currentPassword: body.currentPassword, newPassword: body.newPassword },
      headers: c.req.raw.headers,
    });
    await context.internalAdapter.updateUser(actor.userId, { mustChangePassword: false });
    return Response.json({ ok: true }, { headers: { "Cache-Control": "private, no-store" } });
  } catch {
    return c.text(
      "パスワードを変更できませんでした。現在のパスワードを確認してください。",
      400,
    );
  }
});
