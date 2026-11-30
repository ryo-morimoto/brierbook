// Data access shared by the REST routes, the MCP endpoint and the pages.
import { questions } from "@schema";
import { and, db, desc, eq, isNull, like, lte, sql } from "void/db";

import { calibrate, misses } from "../core/calibration";
import {
  statusOf,
  validateForecast,
  validateNew,
  validateOutcome,
  validatePatch,
} from "../core/question";
import type {
  Author,
  Errors,
  NewQuestion,
  Outcome,
  Question,
  QuestionPatch,
  Status,
} from "../core/question";

type Row = typeof questions.$inferSelect;

export class InputError extends Error {
  constructor(public errors: Errors) {
    super(Object.values(errors).join("; "));
  }
}

export function today(timeZone = "Asia/Tokyo"): string {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

export type QuestionView = Question & { status: Status };

function toView(r: Row, day: string): QuestionView {
  const q: Question = {
    id: r.id,
    title: r.title,
    context: r.context,
    links: JSON.parse(r.links) as Array<string>,
    tags: JSON.parse(r.tags) as Array<string>,
    resolveBy: r.resolveBy,
    forecast: r.forecast,
    forecastAt: r.forecastAt,
    outcome: r.outcome,
    resolvedAt: r.resolvedAt,
    resolutionNote: r.resolutionNote,
    createdBy: r.createdBy,
    createdAt: r.createdAt,
    updatedAt: r.updatedAt,
  };
  return { ...q, status: statusOf(q, day) };
}

const now = () => new Date().toISOString();

export interface ListFilter {
  status?: Status;
  tag?: string;
  limit?: number;
}

export async function listQuestions(
  f: ListFilter = {},
  day = today()
): Promise<Array<QuestionView>> {
  const conds = [];
  if (f.tag) {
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
  return rows.map((r) => toView(r, day));
}

export async function getQuestion(id: number): Promise<QuestionView | null> {
  const [r] = await db.select().from(questions).where(eq(questions.id, id));
  return r ? toView(r, today()) : null;
}

export async function createQuestion(
  input: NewQuestion,
  author: Author
): Promise<QuestionView> {
  const errors = validateNew(input);
  if (Object.keys(errors).length) {
    throw new InputError(errors);
  }
  const [r] = await db
    .insert(questions)
    .values({
      title: input.title.trim(),
      context: input.context ?? "",
      links: JSON.stringify(input.links ?? []),
      tags: JSON.stringify(input.tags ?? []),
      resolveBy: input.resolveBy,
      createdBy: author,
    })
    .returning();
  return toView(r, today());
}

export async function updateQuestion(
  id: number,
  patch: QuestionPatch
): Promise<QuestionView | null> {
  const errors = validatePatch(patch);
  if (Object.keys(errors).length) {
    throw new InputError(errors);
  }
  const set: Partial<typeof questions.$inferInsert> = { updatedAt: now() };
  if (patch.title !== undefined) {
    set.title = patch.title.trim();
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
  return r ? toView(r, today()) : null;
}

// Only the human may call this (enforced by the routes).
export async function setForecast(
  id: number,
  forecast: number
): Promise<QuestionView | null> {
  const err = validateForecast(forecast);
  if (err) {
    throw new InputError({ forecast: err });
  }
  const t = now();
  const [r] = await db
    .update(questions)
    .set({ forecast, forecastAt: t, updatedAt: t })
    .where(eq(questions.id, id))
    .returning();
  return r ? toView(r, today()) : null;
}

export async function resolveQuestion(
  id: number,
  outcome: Outcome | null,
  note = ""
): Promise<QuestionView | null> {
  if (outcome !== null) {
    const err = validateOutcome(outcome);
    if (err) {
      throw new InputError({ outcome: err });
    }
  }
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
  return r ? toView(r, today()) : null;
}

export async function deleteQuestion(id: number): Promise<boolean> {
  const r = await db
    .delete(questions)
    .where(eq(questions.id, id))
    .returning({ id: questions.id });
  return r.length > 0;
}

export async function calibrationReport(tag?: string) {
  const all = await listQuestions({ status: "resolved", tag, limit: 500 });
  return { ...calibrate(all), misses: misses(all, 10) };
}
