import { defineHandler } from "void";
import { isDenied, requireCapability } from "../../src/staff/authorize";

export const loader = defineHandler(async (c) => {
  const actor = await requireCapability(c, "users.manage");
  if (isDenied(actor)) return actor;
  return { name: actor.kind === "user" ? actor.name : "合鍵" };
});
