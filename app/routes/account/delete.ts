import { defineHandler } from "void";
import { getAuth, getSession } from "void/auth";
import { db, eq } from "void/db";
import { buyerApplications } from "../../src/modules/buyers/schema";

export const POST = defineHandler(async (c) => {
  const session = getSession();
  const user = session?.user as (NonNullable<typeof session>['user'] & { role?: string; banned?: boolean }) | undefined;
  if (!user || user.role !== "buyer" || user.banned) return c.text("ログインしてください。", 403);
  const auth = await getAuth(c);
  const context = await auth.$context;
  await context.internalAdapter.deleteUser(user.id);
  try {
    await db.delete(buyerApplications).where(eq(buyerApplications.userId, user.id));
  } catch (error) {
    console.error("buyer application cleanup failed", error instanceof Error ? error.name : "UNKNOWN");
  }
  return c.body(null, 204);
});
