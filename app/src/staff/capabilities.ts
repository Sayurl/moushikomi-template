export const CAPABILITIES = [
  "applications.view",
  "applications.updateStatus",
  "applications.export",
  "forms.manage",
  "shipping.manage",
  "payments.view",
  "settings.manage",
  "users.manage",
  "audit.view",
] as const;

export type Capability = (typeof CAPABILITIES)[number];
export type StaffRole = "owner" | "staff" | "viewer";

const ROLE_CAPABILITIES: Record<StaffRole, Capability[]> = {
  owner: [...CAPABILITIES],
  staff: ["applications.view", "applications.updateStatus", "shipping.manage"],
  viewer: ["applications.view"],
};

export function isCapability(value: unknown): value is Capability {
  return typeof value === "string" && (CAPABILITIES as readonly string[]).includes(value);
}

export function capabilitiesForRole(role: string | null | undefined): Capability[] {
  return role && role in ROLE_CAPABILITIES ? [...ROLE_CAPABILITIES[role as StaffRole]] : [];
}
