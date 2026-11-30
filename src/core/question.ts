// A question is a yes/no claim about the world that can be checked later.
// The agent writes the question and its context; only the human writes the forecast.

export type Outcome = "yes" | "no" | "annulled";

export type Author = "agent" | "human";

export interface Question {
  id: number;
  title: string; // one line; asks about the outcome only, never contains the recommendation
  context: string; // markdown: why this question exists, what work it is tied to
  links: Array<string>; // issue / PR / doc URLs the question is tied to
  tags: Array<string>; // e.g. "reading:keep-compat", "repo:brierbook"
  resolveBy: string; // YYYY-MM-DD: the first day the outcome can be checked
  forecast: number | null; // probability of "yes", 0..1, written by the human
  forecastAt: string | null; // ISO timestamp
  outcome: Outcome | null;
  resolvedAt: string | null; // ISO timestamp
  resolutionNote: string; // evidence for the outcome
  createdBy: Author;
  createdAt: string;
  updatedAt: string;
}

export type Status = "awaiting_forecast" | "open" | "due" | "resolved";

// `today` is YYYY-MM-DD in the user's time zone.
export function statusOf(
  q: Pick<Question, "forecast" | "outcome" | "resolveBy">,
  today: string
): Status {
  if (q.outcome !== null) {
    return "resolved";
  }
  if (q.resolveBy <= today) {
    return "due";
  }
  if (q.forecast === null) {
    return "awaiting_forecast";
  }
  return "open";
}

export interface NewQuestion {
  title: string;
  context?: string;
  links?: Array<string>;
  tags?: Array<string>;
  resolveBy: string;
  createdBy?: Author;
}

export interface QuestionPatch {
  title?: string;
  context?: string;
  links?: Array<string>;
  tags?: Array<string>;
  resolveBy?: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TAG = /^[a-z0-9][a-z0-9:._\-/]*$/;

function isValidDate(s: string): boolean {
  if (!DATE.test(s)) {
    return false;
  }
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export type Errors = Record<string, string>;

function checkCommon(p: QuestionPatch, errors: Errors) {
  if (p.title !== undefined) {
    const t = p.title.trim();
    if (t.length === 0) {
      errors.title = "title is required";
    } else if (t.includes("\n")) {
      errors.title = "title must be one line";
    } else if (t.length > 200) {
      errors.title = "title must be at most 200 characters";
    }
  }
  if (p.resolveBy !== undefined && !isValidDate(p.resolveBy)) {
    errors.resolveBy = "resolveBy must be a date in YYYY-MM-DD";
  }
  if (p.links !== undefined) {
    for (const l of p.links) {
      try {
        new URL(l);
      } catch {
        errors.links = `not a URL: ${l}`;
        break;
      }
    }
  }
  if (p.tags !== undefined) {
    for (const t of p.tags) {
      if (!TAG.test(t)) {
        errors.tags = `tags are lowercase words like "reading:keep-compat": ${t}`;
        break;
      }
    }
  }
  if (p.context !== undefined && p.context.length > 10_000) {
    errors.context = "context must be at most 10000 characters";
  }
}

export function validateNew(input: NewQuestion): Errors {
  const errors: Errors = {};
  if (typeof input.title !== "string") {
    errors.title = "title is required";
  }
  if (typeof input.resolveBy !== "string") {
    errors.resolveBy = "resolveBy is required";
  }
  if (Object.keys(errors).length > 0) {
    return errors;
  }
  checkCommon(input, errors);
  if (
    input.createdBy !== undefined &&
    input.createdBy !== "agent" &&
    input.createdBy !== "human"
  ) {
    errors.createdBy = 'createdBy must be "agent" or "human"';
  }
  return errors;
}

export function validatePatch(patch: QuestionPatch): Errors {
  const errors: Errors = {};
  checkCommon(patch, errors);
  return errors;
}

export function validateForecast(p: unknown): string | null {
  if (typeof p !== "number" || Number.isNaN(p)) {
    return "forecast must be a number";
  }
  if (p < 0 || p > 1) {
    return "forecast must be between 0 and 1";
  }
  return null;
}

export function validateOutcome(o: unknown): string | null {
  if (o === "yes" || o === "no" || o === "annulled") {
    return null;
  }
  return 'outcome must be "yes", "no" or "annulled"';
}

// Accepts 0.7, "0.7", "70%", "70".
export function parseForecast(s: string): number | null {
  const t = s.trim();
  const pct = t.endsWith("%");
  const n = Number(pct ? t.slice(0, -1) : t);
  if (!Number.isFinite(n)) {
    return null;
  }
  const p = pct || n > 1 ? n / 100 : n;
  return p >= 0 && p <= 1 ? p : null;
}
