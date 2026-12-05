export type CampaignRevision = { status: string; id: number };
export const CAMPAIGN_SLUG_PATTERN = /^[a-z0-9-]{3,32}$/;

export function validCampaignId(value: unknown): value is string {
  return typeof value === "string" && CAMPAIGN_SLUG_PATTERN.test(value);
}

export function publicCampaignChoice(openCampaigns: { id: string; name: string }[]) {
  if (openCampaigns.length === 0) return { kind: "empty" as const };
  if (openCampaigns.length === 1) return { kind: "single" as const, id: openCampaigns[0].id };
  return { kind: "list" as const, campaigns: openCampaigns };
}

export function campaignPriceEditable(moduleIds: string[]): boolean {
  return moduleIds.some(id => id === "stripe" || id === "bank-transfer");
}

export function publishedRevisionForCopy<T extends CampaignRevision>(rows: T[]): T | null {
  return rows.filter(row => row.status === "published").sort((a, b) => b.id - a.id)[0] ?? null;
}

export function reminderSettingsForCopy<T extends { eventAt: string | null; eventEnabled: number }>(row: T): T {
  return { ...row, eventAt: null, eventEnabled: 0 };
}
