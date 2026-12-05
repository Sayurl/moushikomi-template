import { getSession } from "void/auth";
import type { CloudContext } from "void";
import { db, eq, inArray } from "void/db";
import { permissionSets, userPermissionSets } from "../modules/staff/schema";
import { capabilitiesForRole, isCapability, type Capability } from "./capabilities";

export type Actor =
  | { kind: "access" | "key"; capabilities: readonly Capability[] }
  | {
      kind: "user";
      userId: string;
      name: string;
      role: string;
      twoFactorEnabled: boolean;
      mustChangePassword: boolean;
      capabilities: readonly Capability[];
    };

declare module "void" {
  interface CloudContextVariables { actor?: Actor | null }
}

export async function resolveActor(c: CloudContext): Promise<Actor | null> {
  const known = c.get("actor") as Actor | null | undefined;
  if (known) return known;
  const state = getSession();
  if (!state) return null;
  const user = state.user as typeof state.user & {
    role?: string;
    banned?: boolean;
    twoFactorEnabled?: boolean;
    mustChangePassword?: boolean;
  };
  if (user.banned) return null;
  const role = user.role;
  if (role !== "owner" && role !== "staff" && role !== "viewer") return null;
  const capabilities = capabilitiesForRole(role);
  const allLinks = await db.select().from(userPermissionSets).where(eq(userPermissionSets.userId, user.id));
  const sets = allLinks.length
    ? await db.select().from(permissionSets).where(inArray(permissionSets.id, allLinks.map((link) => link.setId)))
    : [];
  const merged = new Set<Capability>(capabilities);
  for (const set of sets) for (const cap of set.capabilities) if (isCapability(cap)) merged.add(cap);
  return {
    kind: "user", userId: user.id, name: user.name, role,
    twoFactorEnabled: user.twoFactorEnabled === true,
    mustChangePassword: user.mustChangePassword === true,
    capabilities: [...merged],
  };
}

export async function requireCapability(c: CloudContext, capability: Capability): Promise<Actor | Response> {
  const actor = await resolveActor(c);
  if (!actor) return c.text("ログインしてください。", 403);
  const path = new URL(c.req.url).pathname;
  if (actor.kind === "user" && actor.mustChangePassword && path !== "/admin/account/password") {
    return c.text("初期パスワードを変更してください。", 403);
  }
  if (actor.kind === "user" && !actor.twoFactorEnabled && path !== "/admin/account/2fa") {
    return c.text("管理画面を使う前に2段階認証を設定してください。", 403);
  }
  if (!actor.capabilities.includes(capability)) return c.text("この操作を行う権限がありません。", 403);
  return actor;
}

export function isDenied(value: Actor | Response): value is Response {
  return value instanceof Response;
}

/**
 * 銀行振込の明細の取り込みと入金の確定。明細には他の取引も含まれる（payments.view）うえ、
 * 反映すると申込の状態が入金済に変わる（applications.updateStatus）ので、両方を求める。
 */
export async function requireBankAccess(c: CloudContext): Promise<Actor | Response> {
  const actor = await requireCapability(c, "payments.view");
  if (isDenied(actor)) return actor;
  return actor.capabilities.includes("applications.updateStatus")
    ? actor
    : c.text("この操作を行う権限がありません。", 403);
}
