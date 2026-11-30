// A question is a yes/no claim about the world that can be checked later.
// The agent writes the question and its context; only the human writes the forecast.
// Shapes and validation live in ./schema.
import type { Question, Status } from "./schema";

// `today` is YYYY-MM-DD in the user's time zone.
export const statusOf = (
  q: Pick<Question, "forecast" | "outcome" | "resolveBy">,
  today: string
): Status => {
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
};

// Accepts 0.7, "0.7", "70%", "70".
export const parseForecast = (s: string): number | null => {
  const t = s.trim();
  const pct = t.endsWith("%");
  const n = Number(pct ? t.slice(0, -1) : t);
  if (!Number.isFinite(n)) {
    return null;
  }
  const p = pct || n > 1 ? n / 100 : n;
  return p >= 0 && p <= 1 ? p : null;
};
