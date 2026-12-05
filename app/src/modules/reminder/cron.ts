import { defineScheduled } from "void";
import { runReminders } from "./runner";

export const cron = "0 0 * * *";

// 予定時刻を「いま」として扱う（実行が遅れても、その日の分として数える）
export default defineScheduled(async (controller) => {
  await runReminders(new Date(controller.scheduledTime));
});
