import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { db, eq, inArray, desc } from "void/db";
import { getSession } from "void/auth";
import { applications, campaigns } from "@schema";
import { buyerApplications } from "../../src/modules/buyers/schema";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => {
  const session = getSession();
  const user = session?.user as (NonNullable<typeof session>['user'] & {
    role?: string; banned?: boolean; twoFactorEnabled?: boolean;
  }) | undefined;
  if (!user || user.role !== "buyer" || user.banned) return { user: null, applications: [] };
  const links = await db.select().from(buyerApplications).where(eq(buyerApplications.userId, user.id));
  const rows = links.length
    ? await db.select({
        receiptCode: applications.receiptCode,
        campaignName: campaigns.name,
        createdAt: applications.createdAt,
        status: applications.status,
      }).from(applications)
        .innerJoin(campaigns, eq(applications.campaignId, campaigns.id))
        .where(inArray(applications.id, links.map((link) => link.applicationId)))
        .orderBy(desc(applications.id))
    : [];
  return {
    user: { name: user.name, twoFactorEnabled: user.twoFactorEnabled === true },
    applications: rows,
  };
});

export const head = defineHead(() => ({
  title: "マイページ",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));
