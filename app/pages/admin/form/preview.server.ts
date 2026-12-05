import { formRevisions } from "@schema";
import { defineHandler, defineHead } from "void";
import type { InferProps } from "void";
import { and, db, desc, eq } from "void/db";
import { DEFAULT_FIELDS, type FormField } from "../../../src/form/fields";
import { CAMPAIGN_ID, publishedFields } from "../../../src/form/revisions";
import { isDenied, requireCapability } from "../../../src/staff/authorize";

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

  const fields = await getPreviewFields(draft?.fields);
  const theme = getTheme(context.req.query("theme"));
  const width = getWidth(context.req.query("width"));
  const checkMode = context.req.query("check") === "1";
  return { fields, theme, width, checkMode };
});

export const head = defineHead<Props>((_context, props) => ({
  title: "フォームプレビュー",
  htmlAttrs: { lang: "ja", "data-theme": props.theme },
  meta: [{ name: "viewport", content: "width=device-width, initial-scale=1" }],
}));

async function getPreviewFields(serializedDraft?: string): Promise<FormField[]> {
  if (!serializedDraft) return publishedFields();

  try {
    return JSON.parse(serializedDraft) as FormField[];
  } catch {
    return DEFAULT_FIELDS;
  }
}

function getTheme(value?: string): "light" | "dark" {
  return value === "dark" ? "dark" : "light";
}

function getWidth(value?: string): 375 | 1280 {
  return value === "1280" ? 1280 : 375;
}
