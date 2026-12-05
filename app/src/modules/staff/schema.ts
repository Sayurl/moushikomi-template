import { sql } from "void/db";
import { primaryKey, sqliteTable, text } from "void/schema-d1";

export const permissionSets = sqliteTable("permission_sets", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  capabilities: text("capabilities", { mode: "json" }).$type<string[]>().notNull(),
  createdAt: text("created_at").notNull().default(sql`(datetime('now'))`),
});

export const userPermissionSets = sqliteTable("user_permission_sets", {
  userId: text("user_id").notNull(),
  setId: text("set_id").notNull().references(() => permissionSets.id, { onDelete: "cascade" }),
}, (table) => [primaryKey({ columns: [table.userId, table.setId] })]);
