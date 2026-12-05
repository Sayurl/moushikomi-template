import { modules } from "../../composition.generated";

export function shippingEnabled(): boolean {
  return modules.some(module => module.manifest.id === "shipping");
}
