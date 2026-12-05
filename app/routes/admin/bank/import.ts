import { and, db, eq } from "void/db";
import { defineHandler } from "void";
import { isDenied, requireBankAccess } from "../../../src/staff/authorize";
import { modules } from "../../../src/composition.generated";
import { applications, campaigns, payments } from "../../../src/modules/core/schema";
import { decodeCarrierFile } from "../../../src/modules/shipping/encoding";
import { bankImportRows } from "../../../src/modules/bank-transfer/schema";
import { detectBankColumns, hashBankRow, normalizeRemitter, parseBankCsv, reconcileBankRows,
  type BankColumns, type BankRow } from "../../../src/modules/bank-transfer/reconcile";
import { changeStatus } from "../../../src/status/change";
import { campaignForRequest } from "../../../src/campaigns";

const enabled = () => modules.some((module) => module.manifest.id === "bank-transfer");
const escape = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replaceAll("\"", "&quot;");

export const POST = defineHandler(async (context) => {
  const actor = await requireBankAccess(context);
  if (isDenied(actor)) return actor;
  if (!enabled()) return new Response("Not found", { status: 404 });
  const selected = await campaignForRequest(context);
  if (!selected) return new Response("Not found", { status: 404 });
  const form = await context.req.formData();
  if (form.get("action") === "confirm") {
    return confirmCandidate(form, new URL(context.req.url).origin, selected.id);
  }
  const file = form.get("file");
  if (!(file instanceof File)) return resultPage("明細ファイルを選択してください", 400, "", selected.id);
  let table: string[][];
  try { table = parseBankCsv(decodeCarrierFile(new Uint8Array(await file.arrayBuffer()))); }
  catch { return resultPage("ファイルを読み取れませんでした", 400, "", selected.id); }
  if (table.length < 2) return resultPage("明細にデータ行がありません", 400, "", selected.id);
  const headers = table[0].map((item) => item.trim().replace(/^\uFEFF/, ""));
  const auto = detectBankColumns(headers);
  const columnIndexes = form.get("date") !== null ? {
    date: Number(form.get("date")), amount: Number(form.get("amount")), name: Number(form.get("name")),
    balance: form.get("balance") === "" ? null : Number(form.get("balance")),
  } : auto;
  if (columnIndexes.date === undefined || columnIndexes.amount === undefined || columnIndexes.name === undefined) {
    return mappingPage(headers, selected.id);
  }
  const columns = { ...columnIndexes, balance: columnIndexes.balance ?? null } as BankColumns;
  const rows = table.slice(1).flatMap((cells): BankRow[] => {
    const amount = Number((cells[columns.amount] ?? "").replaceAll(",", "").replace(/[円￥\s]/g, ""));
    const date = cells[columns.date]?.trim() ?? "";
    const name = cells[columns.name]?.trim() ?? "";
    if (!date || !name || !Number.isSafeInteger(amount) || amount <= 0) return [];
    const balance = columns.balance === null ? undefined : cells[columns.balance]?.trim();
    return [{ date, amount, name, ...(balance ? { balance } : {}) }];
  });
  const apps = await db.select({
    id: applications.id, receiptCode: applications.receiptCode, status: applications.status,
    campaignId: applications.campaignId,
  }).from(applications);
  const campaignRows = await db.select({ id: campaigns.id, name: campaigns.name }).from(campaigns);
  const campaignNames = new Map(campaignRows.map(row => [row.id, row.name]));
  const appIds = new Set(apps.map((app) => app.id));
  const paymentRows = appIds.size ? await db.select({ applicationId: payments.applicationId, amount: payments.amount,
    status: payments.status }).from(payments).where(eq(payments.method, "bank_transfer")) : [];
  const refs = apps.map((app) => {
    const payment = paymentRows.find((item) => item.applicationId === app.id);
    return { receiptCode: app.receiptCode, applicationId: app.id, status: app.status,
      amount: payment?.amount ?? 0, paymentStatus: payment?.status ?? null };
  });
  const matches = reconcileBankRows(rows, refs);
  const occurrences = new Map<string, number>();
  const rowOccurrences = rows.map((row) => {
    const base = `${row.date}\u001f${row.amount}\u001f${normalizeRemitter(row.name)}`;
    const occurrence = (occurrences.get(base) ?? 0) + 1;
    occurrences.set(base, occurrence);
    return occurrence;
  });
  let applied = 0;
  let skipped = 0;
  const appliedCampaignNames = new Set<string>();
  const candidates: string[] = [];
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    if (match.kind === "other") continue;
    const row = match.row;
    const hash = await hashBankRow(row, rowOccurrences[i]);
    const [duplicate] = await db.select({ rowHash: bankImportRows.rowHash }).from(bankImportRows)
      .where(eq(bankImportRows.rowHash, hash));
    if (duplicate) { skipped++; continue; }
    if (match.kind === "automatic") {
      if (await applyPayment(match.applicationId, hash, row.amount, new URL(context.req.url).origin)) {
        applied++;
        const campaignId = apps.find(app => app.id === match.applicationId)?.campaignId;
        const campaignName = campaignNames.get(campaignId ?? "");
        if (campaignName) appliedCampaignNames.add(campaignName);
      } else {
        candidates.push(candidateForm(
          match.applicationId, row, rowOccurrences[i],
          "この行は自動反映できませんでした。" +
            "申込状態や重複を確認してください。",
          false,
          campaignNames.get(apps.find(app => app.id === match.applicationId)?.campaignId ?? "") ?? "",
          selected.id,
        ));
      }
    } else {
      candidates.push(candidateForm(match.applicationId, row, rowOccurrences[i], match.reason, true,
        campaignNames.get(apps.find(app => app.id === match.applicationId)?.campaignId ?? "") ?? "",
        selected.id));
    }
  }
  const otherCount = matches.filter((match) => match.kind === "other").length;
  const summary = `${applied}件を自動反映しました。` +
    (appliedCampaignNames.size ? `（${[...appliedCampaignNames].map(name => escape(name)).join("、")}）` : "") +
    `確認候補 ${candidates.length}件、その他 ${otherCount}件。` +
    (skipped ? `反映済みの行と同じ内容の ${skipped}件は飛ばしました。` +
      (columns.balance === null
        ? "残高の列が無い明細では、同じ日・同じ金額・同じ依頼人名の別の振込も" +
          "同じ内容として扱われます。" +
          "別のファイルに分かれた入金が含まれていないか、" +
          "申込の状態で確かめてください。"
        : "")
      : "");
  return resultPage(summary, 200, candidates.join(""), selected.id);
});

async function applyPayment(
  applicationId: number, hash: string, paidAmount: number, origin?: string,
): Promise<boolean> {
  const [application] = await db.select({ id: applications.id, status: applications.status,
    campaignId: applications.campaignId }).from(applications).where(eq(applications.id, applicationId));
  const validAmount = Number.isSafeInteger(paidAmount) && paidAmount > 0;
  if (!application || application.status !== "awaiting_payment" || !validAmount) {
    return false;
  }
  const [payment] = await db.select({ id: payments.id }).from(payments).where(and(
    eq(payments.applicationId, applicationId), eq(payments.method, "bank_transfer"), eq(payments.status, "created"),
  ));
  if (!payment) return false;
  const [existingRow] = await db.select({ rowHash: bankImportRows.rowHash }).from(bankImportRows)
    .where(eq(bankImportRows.rowHash, hash));
  if (existingRow) return false;

  try {
    const [insertedRows, updatedPayments] = await db.batch([
      db.insert(bankImportRows).values({ rowHash: hash, applicationId })
        .onConflictDoNothing().returning({ rowHash: bankImportRows.rowHash }),
      db.update(payments).set({ status: "paid", paidAmount, externalRef: hash,
        paidAt: new Date().toISOString() }).where(and(
          eq(payments.id, payment.id), eq(payments.status, "created"),
        )).returning({ id: payments.id }),
    ]);
    if (insertedRows.length !== 1 || updatedPayments.length !== 1) {
      await rollbackPayment(payment.id, hash, applicationId, insertedRows.length === 1);
      return false;
    }
  } catch {
    return false;
  }

  try {
    const result = await changeStatus(application.campaignId, applicationId, "paid", "bank_import", { origin });
    if (result.ok) return true;
  } catch {
    // DB の状態変更に失敗した場合も、決済と明細ハッシュを取り消す
  }
  await rollbackPayment(payment.id, hash, applicationId, true);
  return false;
}

async function rollbackPayment(
  paymentId: number,
  hash: string,
  applicationId: number,
  deleteRow: boolean,
): Promise<void> {
  const updatePayment = db.update(payments)
    .set({ status: "created", paidAmount: null, externalRef: null, paidAt: null })
    .where(and(eq(payments.id, paymentId), eq(payments.status, "paid"), eq(payments.externalRef, hash)));
  if (!deleteRow) {
    await db.batch([updatePayment]);
    return;
  }
  const deleteRowHash = db.delete(bankImportRows).where(and(
    eq(bankImportRows.rowHash, hash), eq(bankImportRows.applicationId, applicationId),
  ));
  await db.batch([updatePayment, deleteRowHash]);
}

async function confirmCandidate(form: FormData, origin: string, campaignId: string): Promise<Response> {
  const applicationId = Number(form.get("applicationId"));
  const amount = Number(form.get("amount"));
  const occurrence = Number(form.get("occurrence"));
  const row: BankRow = {
    date: String(form.get("date") ?? ""), amount, name: String(form.get("name") ?? ""),
    ...(form.get("balance") ? { balance: String(form.get("balance")) } : {}),
  };
  if (!Number.isSafeInteger(applicationId) || !Number.isSafeInteger(amount) || amount <= 0 ||
    !Number.isSafeInteger(occurrence) || occurrence <= 0 || !row.date || !row.name) {
    return resultPage("確認情報が正しくありません", 409, "", campaignId);
  }
  const [application] = await db.select({ id: applications.id, receiptCode: applications.receiptCode,
    status: applications.status, campaignId: applications.campaignId }).from(applications)
    .where(eq(applications.id, applicationId));
  if (!application || application.status !== "awaiting_payment" || !normalizeRemitter(row.name)
    .includes(application.receiptCode.replaceAll("-", "").toUpperCase())) {
    return resultPage(
      "申込番号、依頼人名、または申込状態を確認してください", 409, "", campaignId,
    );
  }
  const hash = await hashBankRow(row, occurrence);
  const applied = await applyPayment(applicationId, hash, amount, origin);
  const [campaign] = application
    ? await db.select({ name: campaigns.name }).from(campaigns).where(eq(campaigns.id, application.campaignId))
    : [];
  const message = applied ? `${campaign?.name ?? ""}：1件を入金済みにしました。` :
    "反映できませんでした。状態と重複を確認してください。";
  return resultPage(message, applied ? 200 : 409, "", campaignId);
}

function candidateForm(
  applicationId: number,
  row: BankRow,
  occurrence: number,
  reason: string,
  confirmable = true,
  campaignName = "",
  campaignId = "default",
): string {
  const confirmation = confirmable
    ? `<form method="post" action="/admin/bank/import?c=${encodeURIComponent(campaignId)}">` +
      `<input type="hidden" name="action" value="confirm">` +
      `<input type="hidden" name="applicationId" value="${applicationId}">` +
      `<input type="hidden" name="occurrence" value="${occurrence}">` +
      `<input type="hidden" name="date" value="${escape(row.date)}">` +
      `<input type="hidden" name="amount" value="${row.amount}">` +
      `<input type="hidden" name="name" value="${escape(row.name)}">` +
      `<input type="hidden" name="balance" value="${escape(row.balance ?? "")}">` +
      `<button>この申込の入金として確定</button></form>`
    : "";
  const label = `${campaignName}・${row.date}・${row.amount}円・${row.name}：${reason}`;
  return `<li><p>${escape(label)}</p>` +
    `${confirmation}</li>`;
}

function mappingPage(headers: string[], campaignId: string): Response {
  const options = (field: string, label: string, optional = false) => `<label>${label}<select name="${field}" ` +
    `${optional ? "" : "required"}>${optional ? '<option value="">なし</option>' : ""}${headers.map((header, i) =>
      `<option value="${i}">${escape(header || `列 ${i + 1}`)}</option>`).join("")}</select></label>`;
  return html(`<h1>明細の列を選択</h1>` +
    `<p>同じファイルをもう一度選び、列を割り当ててください。</p>` +
    `<form method="post" action="/admin/bank/import?c=${encodeURIComponent(campaignId)}" ` +
    `enctype="multipart/form-data"><input type="file" name="file" required>` +
    `${options("date", "日付")}${options("amount", "金額")}${options("name", "依頼人名")}` +
    `${options("balance", "残高（任意）", true)}<button>照合する</button></form>`);
}

function resultPage(message: string, status: number, candidates = "", campaignId = "default"): Response {
  const candidateSection = candidates ? `<h2>確認が必要な候補</h2><ul>${candidates}</ul>` : "";
  return html(`<h1>入金取込結果</h1><p>${escape(message)}</p>${candidateSection}` +
    `<a href="/admin/bank?c=${encodeURIComponent(campaignId)}">銀行振込へ戻る</a>`, status);
}
function html(content: string, status = 200): Response {
  const shell = `<html lang="ja"><meta charset="utf-8">` +
    `<meta name="viewport" content="width=device-width,initial-scale=1">` +
    `<title>銀行振込</title><main>${content}</main></html>`;
  return new Response(shell, { status,
      headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "private, no-store" } });
}
