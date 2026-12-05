import { formFields } from "../form-definition";

const STATUS_LABEL: Record<string, string> = { received: "受付", confirmed: "確認", accepted: "確定" };
const TIME_ZONE = "Asia/Tokyo";

export interface CsvRow {
  receiptCode: string;
  createdAt: string;
  status: string;
  email: string;
  payload: Record<string, string>;
}

/**
 * 表計算ソフトで開いたときに式として解釈されないよう、先頭が = + - @ タブ 改行 のセルは ' を前置する
 * （CSV インジェクション対策）。すべてのセルを " で囲む
 */
export function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function toJst(utc: string): string {
  const d = new Date(`${utc.replace(" ", "T")}Z`);
  if (Number.isNaN(d.getTime())) return utc;
  const parts = new Intl.DateTimeFormat("ja-JP", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}/${get("month")}/${get("day")} ${get("hour")}:${get("minute")}:${get("second")}`;
}

/** 申込一覧の CSV（Excel で文字化けしないよう UTF-8 BOM 付き、CRLF） */
export function applicationsCsv(rows: CsvRow[]): string {
  const payloadFields = formFields.filter((f) => f.type !== "email");
  const header = ["受付番号", "受付日時（日本時間）", "状態", "メールアドレス", ...payloadFields.map((f) => f.label)];
  const lines = [header, ...rows.map((r) => [
    r.receiptCode,
    toJst(r.createdAt),
    STATUS_LABEL[r.status] ?? r.status,
    r.email,
    ...payloadFields.map((f) => r.payload[f.name] ?? ""),
  ])];
  return `﻿${lines.map((cells) => cells.map(csvCell).join(",")).join("\r\n")}\r\n`;
}
