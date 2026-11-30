import { sql } from "void/db";
import { integer, real, sqliteTable, text } from "void/schema-d1";

// One row per question. links and tags are JSON arrays stored as text.
export const questions = sqliteTable("questions", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  title: text("title").notNull(),
  context: text("context").notNull().default(""),
  links: text("links").notNull().default("[]"),
  tags: text("tags").notNull().default("[]"),
  resolveBy: text("resolve_by").notNull(),
  forecast: real("forecast"),
  forecastAt: text("forecast_at"),
  outcome: text("outcome", { enum: ["yes", "no", "annulled"] }),
  resolvedAt: text("resolved_at"),
  resolutionNote: text("resolution_note").notNull().default(""),
  createdBy: text("created_by", { enum: ["agent", "human"] })
    .notNull()
    .default("agent"),
  createdAt: text("created_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  updatedAt: text("updated_at")
    .notNull()
    .default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
});
