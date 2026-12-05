import type { ModuleManifest } from "../types";

/** 定員・締切：定員に達するか締切を過ぎたら、自動で受付を止める */
export const manifest: ModuleManifest = {
  id: "capacity",
  label: "定員と締切",
  description: "定員に達したとき、または締切を過ぎたときに、自動で受付を締め切ります。",
  inputs: [
    { key: "capacity", label: "定員（人数）", type: "number", required: true, help: "この人数に達したら自動で締め切ります" },
    {
      key: "deadline",
      label: "締切日時",
      type: "datetime",
      required: false,
      help: "空欄なら締切日時なし（定員でのみ締め切ります）",
    },
  ],
  // deadline は UTC の 'YYYY-MM-DD HH:MM:SS'（SQLite の datetime('now') と同じ形）で受け取る
  seed: (inputs, quote) => [
    `INSERT INTO campaign_limits (campaign_id, capacity, deadline) VALUES ('default', ${quote(Number(inputs.capacity))}, ${quote(inputs.deadline || null)});`,
  ],
};
