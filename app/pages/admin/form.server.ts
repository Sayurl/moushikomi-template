import { formRevisions } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { and, db, eq, desc } from "void/db";
import { DEFAULT_FIELDS, type FormField } from "../../src/form/fields";
import { CAMPAIGN_ID, publishedFields } from "../../src/form/revisions";
import { isDenied, requireCapability } from "../../src/staff/authorize";

export type Props = InferProps<typeof loader>;
export const loader = defineHandler(async context => {
  const actor = await requireCapability(context, "forms.manage");
  if (isDenied(actor)) return actor;
  context.header("Cache-Control", "private, no-store");

  const [draft] = await db.select()
    .from(formRevisions)
    .where(and(
      eq(formRevisions.campaignId, CAMPAIGN_ID),
      eq(formRevisions.status, "draft"),
    ))
    .orderBy(desc(formRevisions.id))
    .limit(1);

  const fields = await getEditorFields(draft?.fields);
  return { fields };
});

async function getEditorFields(serializedDraft?: string): Promise<FormField[]> {
  if (!serializedDraft) return publishedFields();

  try {
    return JSON.parse(serializedDraft) as FormField[];
  } catch {
    return DEFAULT_FIELDS;
  }
}

export const head = defineHead(() => ({
  title: "フォームの項目を編集",
  meta: [{ name: "robots", content: "noindex, nofollow" }],
}));
