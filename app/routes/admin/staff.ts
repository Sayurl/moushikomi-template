import { twoFactorTable, userTable } from "../../.void/better-auth-schema";
import { defineHandler } from "void";
import { getAuth } from "void/auth";
import { and, db, eq, sql } from "void/db";
import { permissionSets, userPermissionSets } from "../../src/modules/staff/schema";
import { CAPABILITIES, isCapability, type Capability } from "../../src/staff/capabilities";
import { isDenied, requireCapability, type Actor } from "../../src/staff/authorize";

export const GET = defineHandler(async (c) => {
  const actor = await requireCapability(c, "users.manage");
  if (isDenied(actor)) return actor;
  const auth = await getAuth(c);
  const authContext = await auth.$context;
  const [users, sets] = await Promise.all([
    authContext.internalAdapter.listUsers(500, 0, { field: "createdAt", direction: "asc" }),
    db.select().from(permissionSets),
  ]);
  const links = await db.select().from(userPermissionSets);
  const safeUsers = users.map((user: {
    id: string;
    name: string;
    email: string;
    twoFactorEnabled?: boolean;
  } & Record<string, unknown>) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    role: (user as typeof user & { role?: string }).role ?? "viewer",
    twoFactorEnabled: user.twoFactorEnabled === true,
    disabled: Boolean((user as typeof user & { banned?: boolean }).banned),
    permissionSetIds: links.filter((link) => link.userId === user.id).map((link) => link.setId),
  }));
  return Response.json({ users: safeUsers, permissionSets: sets, capabilities: CAPABILITIES }, {
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
});

export const POST = defineHandler(async (c) => {
  const actor = await requireCapability(c, "users.manage");
  if (isDenied(actor)) return actor;
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  if (!body || typeof body.operation !== "string") return error("操作が正しくありません。", 400);
  const auth = await getAuth(c);
  const authContext = await auth.$context;
  const internal = authContext.internalAdapter;
  const ownerOnly = await guardOwnerOperations(actor, body);
  if (ownerOnly) return ownerOnly;

  if (body.operation === "create-user") {
    const name = text(body.name, 100);
    const email = text(body.email, 254).toLowerCase();
    const role = body.role;
    if (!name || !/^\S+@\S+\.\S+$/.test(email) || !["owner", "staff", "viewer"].includes(String(role))) {
      return error("名前、メールアドレス、ロールを確認してください。", 400);
    }
    const tempPassword = randomPassword();
    try {
      const user = await internal.createUser({
        name, email, emailVerified: true, role, banned: false, twoFactorEnabled: false,
        mustChangePassword: true,
      }, { method: "admin" });
      const password = await authContext.password.hash(tempPassword);
      await internal.createAccount({
        userId: user.id, accountId: user.id, providerId: "credential", password,
      });
      return Response.json({ userId: user.id, temporaryPassword: tempPassword }, {
        headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
      });
    } catch {
      return error(
        "ユーザーを作成できませんでした。メールアドレスを確認してください。",
        409,
      );
    }
  }

  const userId = text(body.userId, 200);
  if (body.operation === "set-user") {
    if (!userId || !["owner", "staff", "viewer"].includes(String(body.role))) {
      return error("ユーザー情報が正しくありません。", 400);
    }
    const [target] = await db.select({ id: userTable.id })
      .from(userTable)
      .where(eq(userTable.id, userId));
    if (!target) return error("ユーザーが見つかりません。", 404);
    const where = [eq(userTable.id, userId)];
    if (body.role !== "owner") where.push(preserveLastOwner(userId));
    const updated = await db.update(userTable)
      .set({ role: body.role as string })
      .where(and(...where))
      .returning({ id: userTable.id });
    if (updated.length === 0) return lastOwnerError();
    await db.delete(userPermissionSets).where(eq(userPermissionSets.userId, userId));
    const ids = Array.isArray(body.permissionSetIds)
      ? body.permissionSetIds.filter((id): id is string => typeof id === "string")
      : [];
    for (const setId of ids) await db.insert(userPermissionSets).values({ userId, setId });
    return Response.json({ ok: true });
  }
  if (body.operation === "set-disabled" && userId) {
    const disabled = body.disabled === true;
    const where = [eq(userTable.id, userId)];
    if (disabled) where.push(preserveLastOwner(userId));
    const updated = await db.update(userTable)
      .set({ banned: disabled })
      .where(and(...where))
      .returning({ id: userTable.id });
    if (updated.length === 0) {
      const [target] = await db.select({ id: userTable.id })
        .from(userTable)
        .where(eq(userTable.id, userId));
      return target ? lastOwnerError() : error("ユーザーが見つかりません。", 404);
    }
    if (disabled) await internal.deleteUserSessions(userId);
    return Response.json({ ok: true });
  }
  if (body.operation === "reset-2fa" && userId) {
    await db.delete(twoFactorTable).where(eq(twoFactorTable.userId, userId));
    await db.update(userTable).set({ twoFactorEnabled: false }).where(eq(userTable.id, userId));
    await internal.deleteUserSessions(userId);
    return Response.json({ ok: true });
  }
  if (body.operation === "save-set") {
    const name = text(body.name, 80);
    const id = text(body.id, 100) || crypto.randomUUID();
    const capabilities = Array.isArray(body.capabilities)
      ? body.capabilities.filter((value): value is Capability => isCapability(value))
      : [];
    if (!name) return error("権限セットの名前を入力してください。", 400);
    await db.insert(permissionSets).values({ id, name, capabilities }).onConflictDoUpdate({
      target: permissionSets.id,
      set: { name, capabilities },
    });
    return Response.json({ ok: true, id });
  }
  if (body.operation === "delete-set") {
    const id = text(body.id, 100);
    if (!id) return error("権限セットを選んでください。", 400);
    await db.delete(permissionSets).where(eq(permissionSets.id, id));
    return Response.json({ ok: true });
  }
  return error("操作が正しくありません。", 400);
});

/**
 * owner を作る・owner にする・owner を変更（無効化・2段階認証のリセット・降格）できるのは、
 * owner 本人か店主の入口（合鍵・Access）だけ。users.manage を権限セットで配られた人が
 * owner を締め出したり、自分を owner に上げたりできないようにする。
 */
async function guardOwnerOperations(actor: Actor, body: Record<string, unknown>): Promise<Response | null> {
  if (actor.kind !== "user" || actor.role === "owner") return null;
  const denied = () => error("owner に関わる操作は owner だけが行えます。", 403);
  if ((body.operation === "create-user" || body.operation === "set-user") && body.role === "owner") return denied();
  if (!["set-user", "set-disabled", "reset-2fa"].includes(String(body.operation))) return null;
  const userId = text(body.userId, 200);
  if (!userId) return null;
  const [target] = await db.select({ role: userTable.role }).from(userTable).where(eq(userTable.id, userId));
  return target?.role === "owner" ? denied() : null;
}

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function preserveLastOwner(userId: string) {
  return sql`(
    COALESCE("banned", 0) != 0
    OR "role" != 'owner'
    OR EXISTS (
      SELECT 1 FROM "user" AS other_owner
      WHERE other_owner."role" = 'owner'
        AND COALESCE(other_owner."banned", 0) = 0
        AND other_owner."id" <> ${userId}
    )
  )`;
}

function lastOwnerError(): Response {
  return error("最後の有効な owner は無効化または降格できません。", 400);
}

function randomPassword(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, "x").slice(0, 28);
}

function error(message: string, status: number): Response {
  return Response.json({ error: message }, {
    status,
    headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" },
  });
}
