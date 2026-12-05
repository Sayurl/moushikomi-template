import { defineScheduled } from "void";
import { runReminders } from "./runner";

export const cron = "0 0 * * *";

export default defineScheduled(async () => {
  await runReminders();
});
