import { applications } from "@schema";
import { defineHandler } from "void";
import { asc, db, eq } from "void/db";
import { applicationsCsv } from "../../src/admin/csv";
import { CAMPAIGN_ID, publishedFields } from "../../src/form/revisions";
import { isDenied, requireCapability } from "../../src/staff/authorize";

/** GET /admin/export → 申込一覧の CSV（管理画面と同じ保護の下に置く） */
export const GET = defineHandler(async (c) => {
  const actor = await requireCapability(c, "applications.export");
  if (isDenied(actor)) return actor;
  const rows = await db
    .select()
    .from(applications)
    .where(eq(applications.campaignId, CAMPAIGN_ID))
    .orderBy(asc(applications.id));
  const stamp = new Date().toISOString().slice(0, 10).replaceAll("-", "");
  return new Response(applicationsCsv(rows, await publishedFields()), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="applications-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
});
