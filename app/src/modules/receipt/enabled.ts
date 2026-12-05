import { modules } from "../../composition.generated";

export function receiptEnabled(): boolean {
  return modules.some(module => module.manifest.id === "receipt");
}
