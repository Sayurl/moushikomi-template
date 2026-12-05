import { sql } from "void/db";
import { integer, sqliteTable, text, uniqueIndex } from "void/schema-d1";
import { applications, campaigns } from "../core/schema";

/** リマインドの有効条件。日時は UTC の SQLite datetime 文字列で保存する。 */
export const reminderSettings = sqliteTable("reminder_settings", {
  campaignId: text("campaign_id").primaryKey().references(() => campaigns.id),
  paymentEnabled: integer("payment_enabled").notNull().default(0),
  paymentAfterDays: integer("payment_after_days").notNull().default(3),
  paymentMaxTimes: integer("payment_max_times").notNull().default(3),
  eventEnabled: integer("event_enabled").notNull().default(0),
  eventAt: text("event_at"),
  eventBeforeDays: integer("event_before_days").notNull().default(1),
});

/** 予約を先に記録する。送信失敗も含めて同じ回を再送しない。 */
export const reminderLog = sqliteTable(
  "reminder_log",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    applicationId: integer("application_id").notNull().references(() => applications.id),
    kind: text("kind", { enum: ["payment", "event"] }).notNull(),
    seq: integer("seq").notNull(),
    sentAt: text("sent_at").notNull().default(sql`(datetime('now'))`),
  },
  (table) => ({
    applicationKindSeq: uniqueIndex("reminder_log_application_kind_seq").on(
      table.applicationId,
      table.kind,
      table.seq,
    ),
  }),
);
