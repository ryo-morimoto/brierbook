// The single source of truth for every shape the API reads or returns.
// Types are derived with z.infer; routes and the CLI parse with these schemas.
import { z } from "zod";

import { parseForecast } from "./question";

export const STATUSES = [
  "awaiting_forecast",
  "open",
  "due",
  "resolved",
] as const;

export const Outcome = z.enum(["yes", "no", "annulled"], {
  error: 'outcome must be "yes", "no" or "annulled"',
});
export type Outcome = z.infer<typeof Outcome>;

export const Author = z.enum(["agent", "human"], {
  error: 'createdBy must be "agent" or "human"',
});
export type Author = z.infer<typeof Author>;

export const Status = z.enum(STATUSES, {
  error: `status must be one of ${STATUSES.join(", ")}`,
});
export type Status = z.infer<typeof Status>;

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const TAG = /^[a-z0-9][a-z0-9:._\-/]*$/u;

const isValidDate = (s: string): boolean => {
  if (!DATE.test(s)) {
    return false;
  }
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

// One line, asks about the outcome only, never contains the recommendation.
const Title = z
  .string({ error: "title is required" })
  .trim()
  .min(1, "title is required")
  .refine((t) => !t.includes("\n"), "title must be one line")
  .max(200, "title must be at most 200 characters");

// Markdown: why this question exists, what work it is tied to.
const Context = z
  .string()
  .max(10_000, "context must be at most 10000 characters");

// Issue / PR / doc URLs the question is tied to.
const Links = z.array(
  z.string().refine((l) => URL.canParse(l), {
    error: (issue) => `not a URL: ${String(issue.input)}`,
  })
);

// Lowercase words, e.g. "reading:keep-compat", "repo:brierbook".
const Tags = z.array(
  z.string().regex(TAG, {
    error: (issue) =>
      `tags are lowercase words like "reading:keep-compat": ${String(issue.input)}`,
  })
);

// YYYY-MM-DD: the first day the outcome can be checked.
const ResolveBy = z
  .string({ error: "resolveBy is required" })
  .refine(isValidDate, "resolveBy must be a date in YYYY-MM-DD");

export const NewQuestion = z.object({
  title: Title,
  context: Context.optional(),
  links: Links.optional(),
  tags: Tags.optional(),
  resolveBy: ResolveBy,
  createdBy: Author.optional(),
});
export type NewQuestion = z.infer<typeof NewQuestion>;

// Forecast and outcome have their own endpoints.
export const QuestionPatch = z.object({
  title: Title.optional(),
  context: Context.optional(),
  links: Links.optional(),
  tags: Tags.optional(),
  resolveBy: ResolveBy.optional(),
});
export type QuestionPatch = z.infer<typeof QuestionPatch>;

// Probability of "yes", 0..1. Also accepts "0.7", "70%" and "70".
export const ForecastInput = z.object({
  forecast: z.preprocess(
    (v) => (typeof v === "string" ? (parseForecast(v) ?? Number.NaN) : v),
    z
      .number({ error: "forecast must be a number" })
      .min(0, "forecast must be between 0 and 1")
      .max(1, "forecast must be between 0 and 1")
  ),
});
export type ForecastInput = z.infer<typeof ForecastInput>;

// A null or missing outcome reopens the question. The note is the evidence.
export const ResolveInput = z.object({
  outcome: Outcome.nullable().default(null),
  note: z.string().default(""),
});
export type ResolveInput = z.infer<typeof ResolveInput>;

export const ListQuery = z.object({
  status: z.preprocess((v) => (v === "" ? undefined : v), Status.optional()),
  tag: z.string().optional(),
  limit: z.preprocess(
    (v) => (v === undefined || v === "" ? undefined : Number(v)),
    z.number({ error: "limit must be a number" }).optional()
  ),
});
export type ListQuery = z.infer<typeof ListQuery>;

// What the API returns for a question. Timestamps are ISO strings.
export const Question = z.object({
  id: z.number().int(),
  title: z.string(),
  context: z.string(),
  links: z.array(z.string()),
  tags: z.array(z.string()),
  resolveBy: z.string(),
  forecast: z.number().nullable(),
  forecastAt: z.string().nullable(),
  outcome: Outcome.nullable(),
  resolvedAt: z.string().nullable(),
  resolutionNote: z.string(),
  createdBy: Author,
  createdAt: z.string(),
  updatedAt: z.string(),
  status: Status,
});
export type Question = z.infer<typeof Question>;

// lo is inclusive; hi is exclusive, except the last bin which includes 1.
export const Bin = z.object({
  lo: z.number(),
  hi: z.number(),
  count: z.number().int(),
  meanForecast: z.number().nullable(),
  hitRate: z.number().nullable(),
});
export type Bin = z.infer<typeof Bin>;

export const Scores = z.object({
  // Resolved yes/no questions with a forecast.
  n: z.number().int(),
  // Mean squared error of the forecast.
  brier: z.number().nullable(),
  // Share of "yes".
  baseRate: z.number().nullable(),
  // Brier of always answering the base rate: p(1-p).
  baselineBrier: z.number().nullable(),
  // 1 - brier / baselineBrier; > 0 means better than the base rate.
  skill: z.number().nullable(),
  bins: z.array(Bin),
  // False under ENOUGH scored questions: read the misses, do not trust the numbers.
  enough: z.boolean(),
});
export type Scores = z.infer<typeof Scores>;

export const Calibration = Scores.extend({
  misses: z.array(Question.extend({ error: z.number() })),
});
export type Calibration = z.infer<typeof Calibration>;

export const ApiError = z.object({
  error: z.string(),
  fields: z.record(z.string(), z.string()).optional(),
});
export type ApiError = z.infer<typeof ApiError>;

// The web edit form sends tags as one space- or comma-separated string and links one per line.
const splitWords = (s: string): Array<string> =>
  s
    .split(/[\s,]+/u)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);

const splitLines = (s: string): Array<string> =>
  s
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

export const QuestionForm = z.object({
  title: Title,
  resolveBy: ResolveBy,
  context: Context,
  tags: z.string().transform(splitWords).pipe(Tags),
  links: z.string().transform(splitLines).pipe(Links),
});
export type QuestionForm = z.input<typeof QuestionForm>;

export const IdInput = z.object({ id: z.coerce.number().int().positive() });
