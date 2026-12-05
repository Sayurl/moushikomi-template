import { DEFAULT_FIELDS, type FormField } from "./fields";
import { db, eq, and, desc } from "void/db";
import { formRevisions } from "../modules/core/schema";

export const CAMPAIGN_ID = "default";

export function normalizedFields(fields: FormField[]) {
  return JSON.stringify(fields);
}

export async function fieldsHash(fields: FormField[]) {
  const bytes = new TextEncoder().encode(normalizedFields(fields));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return [...digest]
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function publishedFields(): Promise<FormField[]> {
  const [row] = await db.select()
    .from(formRevisions)
    .where(and(
      eq(formRevisions.campaignId, CAMPAIGN_ID),
      eq(formRevisions.status, "published"),
    ))
    .orderBy(desc(formRevisions.id))
    .limit(1);
  if (!row) return DEFAULT_FIELDS;
  try {
    return JSON.parse(row.fields) as FormField[];
  } catch {
    return DEFAULT_FIELDS;
  }
}
