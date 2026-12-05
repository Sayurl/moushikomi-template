import { defineHandler } from "void";
import type { InferProps } from "void";
import { isDenied, requireCapability } from "../../src/staff/authorize";

export type Props = InferProps<typeof loader>;
export const loader = defineHandler(async (c) => {
  const actor = await requireCapability(c, "users.manage");
  if (isDenied(actor)) return actor;
  return { name: actor.kind === "user" ? actor.name : "合鍵" };
});
