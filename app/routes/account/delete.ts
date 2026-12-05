import { defineHandler } from "void";
import { getAuth, getSession } from "void/auth";
import { db, eq } from "void/db";
import { buyerApplications } from "../../src/modules/buyers/schema";

export const POST = defineHandler(async (c) => {
  const session = getSession();
  const user = session?.user as (NonNullable<typeof session>['user'] & { role?: string; banned?: boolean }) | undefined;
  if (!user || user.role !== "buyer" || user.banned) return c.text("ログインしてください。", 403);
  await db.delete(buyerApplications).where(eq(buyerApplications.userId, user.id));
  const auth = await getAuth(c);
  const context = await auth.$context;
  await context.internalAdapter.deleteUser(user.id);
  return c.body(null, 204);
});
