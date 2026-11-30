// Data access shared by the REST routes, the MCP endpoint and the pages.
// Inputs arrive already parsed with the schemas in src/core/schema.
import { questions } from "@schema";
import { and, db, desc, eq, isNull, like, lte, sql } from "void/db";
import { z } from "zod";

import { calibrate, misses } from "../core/calibration";
import { statusOf } from "../core/question";
import type {
  Author,
  Calibration,
  ListQuery,
  NewQuestion,
  Outcome,
  Question,
  QuestionPatch,
} from "../core/schema";

type Row = typeof questions.$inferSelect;

// links and tags are JSON arrays stored as text.
const StringList = z.array(z.string());

export const today = (timeZone = "Asia/Tokyo"): string =>
  // en-CA formats as YYYY-MM-DD
  new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());

const toQuestion = (r: Row, day: string): Question => {
  const q = {
    ...r,
    links: StringList.parse(JSON.parse(r.links)),
    tags: StringList.parse(JSON.parse(r.tags)),
  };
  return { ...q, status: statusOf(q, day) };
};

const toQuestionOrNull = (r: Row | undefined): Question | null =>
  r === undefined ? null : toQuestion(r, today());

const now = () => new Date().toISOString();

export const listQuestions = async (
  f: ListQuery = {},
  day = today()
): Promise<Array<Question>> => {
  const conds = [];
  if (f.tag !== undefined && f.tag !== "") {
    conds.push(like(questions.tags, `%${JSON.stringify(f.tag)}%`));
  }
  if (f.status === "resolved") {
    conds.push(sql`${questions.outcome} is not null`);
  }
  if (f.status === "due") {
    conds.push(and(isNull(questions.outcome), lte(questions.resolveBy, day)));
  }
  if (f.status === "awaiting_forecast" || f.status === "open") {
    conds.push(
      and(isNull(questions.outcome), sql`${questions.resolveBy} > ${day}`),
      f.status === "open"
        ? sql`${questions.forecast} is not null`
        : isNull(questions.forecast)
    );
  }
  const rows = await db
    .select()
    .from(questions)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(f.status === "due" ? questions.resolveBy : desc(questions.id))
    .limit(Math.min(f.limit ?? 100, 500));
  return rows.map((r) => toQuestion(r, day));
};

export const getQuestion = async (id: number): Promise<Question | null> => {
  const [r] = await db.select().from(questions).where(eq(questions.id, id));
  return toQuestionOrNull(r);
};

export const createQuestion = async (
  input: NewQuestion,
  author: Author
): Promise<Question> => {
  const [r] = await db
    .insert(questions)
    .values({
      title: input.title,
      context: input.context ?? "",
      links: JSON.stringify(input.links ?? []),
      tags: JSON.stringify(input.tags ?? []),
      resolveBy: input.resolveBy,
      createdBy: author,
    })
    .returning();
  return toQuestion(r, today());
};

export const updateQuestion = async (
  id: number,
  patch: QuestionPatch
): Promise<Question | null> => {
  const set: Partial<typeof questions.$inferInsert> = { updatedAt: now() };
  if (patch.title !== undefined) {
    set.title = patch.title;
  }
  if (patch.context !== undefined) {
    set.context = patch.context;
  }
  if (patch.links !== undefined) {
    set.links = JSON.stringify(patch.links);
  }
  if (patch.tags !== undefined) {
    set.tags = JSON.stringify(patch.tags);
  }
  if (patch.resolveBy !== undefined) {
    set.resolveBy = patch.resolveBy;
  }
  const [r] = await db
    .update(questions)
    .set(set)
    .where(eq(questions.id, id))
    .returning();
  return toQuestionOrNull(r);
};

// Only the human may call this (enforced by the routes).
export const setForecast = async (
  id: number,
  forecast: number
): Promise<Question | null> => {
  const t = now();
  const [r] = await db
    .update(questions)
    .set({ forecast, forecastAt: t, updatedAt: t })
    .where(eq(questions.id, id))
    .returning();
  return toQuestionOrNull(r);
};

// A null outcome reopens the question.
export const resolveQuestion = async (
  id: number,
  outcome: Outcome | null,
  note = ""
): Promise<Question | null> => {
  const t = now();
  const [r] = await db
    .update(questions)
    .set({
      outcome,
      resolvedAt: outcome === null ? null : t,
      resolutionNote: note,
      updatedAt: t,
    })
    .where(eq(questions.id, id))
    .returning();
  return toQuestionOrNull(r);
};

export const deleteQuestion = async (id: number): Promise<boolean> => {
  const r = await db
    .delete(questions)
    .where(eq(questions.id, id))
    .returning({ id: questions.id });
  return r.length > 0;
};

export const calibrationReport = async (tag?: string): Promise<Calibration> => {
  const all = await listQuestions({ status: "resolved", tag, limit: 500 });
  return { ...calibrate(all), misses: misses(all, 10) };
};
