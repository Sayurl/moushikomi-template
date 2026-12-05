import { formRevisions } from "@schema";
import { defineHandler } from "void";
import { and, db, eq } from "void/db";
import { validateFields, type FormField } from "../../src/form/fields";
import { fieldsHash } from "../../src/form/revisions";
import { isDenied, requireCapability } from "../../src/staff/authorize";
import { campaignForRequest } from "../../src/campaigns";

const responseHeaders = {
  "Content-Type": "application/json; charset=utf-8",
  "Cache-Control": "private, no-store",
};

const requiredVariants = [
  "375:light",
  "375:dark",
  "1280:light",
  "1280:dark",
];

interface CheckedVariant {
  width: number;
  theme: "light" | "dark";
  ok: boolean;
  problems: string[];
}

interface CheckResult {
  hash: string;
  checkedAt: string;
  variants: CheckedVariant[];
}

export const POST = defineHandler(async context => {
  const actor = await requireCapability(context, "forms.manage");
  if (isDenied(actor)) return actor;
  const campaign = await campaignForRequest(context);
  if (!campaign) return new Response("Not found", { status: 404 });
  const body = await context.req.json().catch(() => null);
  if (body?.operation === "save") return saveDraft(campaign.id, body.fields);
  if (body?.operation === "check") return saveCheckResult(campaign.id, body.result);
  if (body?.operation === "publish") return publishDraft(campaign.id);
  return jsonResponse({ error: "操作が正しくありません。" }, 400);
});

async function saveDraft(campaignId: string, rawFields: unknown): Promise<Response> {
  const validation = validateFields(rawFields);
  if (!validation.ok) return jsonResponse({ errors: validation.errors }, 400);

  const fields = rawFields as FormField[];
  const hash = await fieldsHash(fields);
  const draft = await findRevision(campaignId, "draft");

  if (draft) {
    await db.update(formRevisions)
      .set({ fields: JSON.stringify(fields), contentHash: hash, checkResult: null })
      .where(eq(formRevisions.id, draft.id));
  } else {
    await db.insert(formRevisions).values({
      campaignId,
      status: "draft",
      fields: JSON.stringify(fields),
      contentHash: hash,
      checkResult: null,
    });
  }

  return jsonResponse({ ok: true, hash });
}

async function saveCheckResult(campaignId: string, rawResult: unknown): Promise<Response> {
  const draft = await findRevision(campaignId, "draft");
  const result = rawResult as CheckResult | null;
  if (!draft || result?.hash !== draft.contentHash || !hasFourVariants(result)) {
    return jsonResponse({
      error: "下書きを保存してから4つの表示チェックをしてください。",
    }, 409);
  }

  if (!hasValidVariantSet(result.variants, true)) {
    return jsonResponse({ error: "表示チェックの結果が正しくありません。" }, 400);
  }

  await db.update(formRevisions)
    .set({ checkResult: JSON.stringify(result) })
    .where(eq(formRevisions.id, draft.id));
  return jsonResponse({ ok: true });
}

async function publishDraft(campaignId: string): Promise<Response> {
  const draft = await findRevision(campaignId, "draft");
  const result = parseCheckResult(draft?.checkResult);
  if (!draft || !isPublishable(draft.contentHash, result)) {
    return jsonResponse({
      error: "4つの表示チェックに合格してから公開してください。",
    }, 409);
  }

  await db.batch([
    db.update(formRevisions)
      .set({ status: "retired" })
      .where(and(
        eq(formRevisions.campaignId, campaignId),
        eq(formRevisions.status, "published"),
      )),
    db.update(formRevisions)
      .set({ status: "published", publishedAt: new Date().toISOString() })
      .where(and(
        eq(formRevisions.id, draft.id),
        eq(formRevisions.status, "draft"),
        eq(formRevisions.contentHash, draft.contentHash),
      )),
  ] as unknown as Parameters<typeof db.batch>[0]);

  return jsonResponse({ ok: true });
}

async function findRevision(campaignId: string, status: "draft" | "published") {
  const [revision] = await db.select()
    .from(formRevisions)
    .where(and(
      eq(formRevisions.campaignId, campaignId),
      eq(formRevisions.status, status),
    ))
    .limit(1);
  return revision;
}

function hasFourVariants(result: CheckResult | null): result is CheckResult {
  return Array.isArray(result?.variants) && result.variants.length === 4;
}

function hasValidVariantSet(variants: CheckedVariant[], requireProblems: boolean): boolean {
  const remaining = new Set(requiredVariants);
  for (const variant of variants) {
    if (!variant || typeof variant !== "object") return false;
    const key = `${variant.width}:${variant.theme}`;
    if (!remaining.delete(key) || typeof variant.ok !== "boolean") return false;
    if (requireProblems && !Array.isArray(variant.problems)) return false;
  }
  return remaining.size === 0;
}

function parseCheckResult(value: string | null | undefined): CheckResult | null {
  if (!value) return null;
  try {
    return JSON.parse(value) as CheckResult;
  } catch {
    return null;
  }
}

function isPublishable(hash: string, result: CheckResult | null): boolean {
  if (!result || result.hash !== hash || !hasFourVariants(result)) return false;
  const variantsPassed = result.variants.every(variant => variant.ok === true);
  return variantsPassed && hasValidVariantSet(result.variants, false);
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders });
}
