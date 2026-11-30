import type { Bin, Question, Scores } from "./schema";

export type Scored = Pick<Question, "forecast" | "outcome">;

export const ENOUGH = 100;

const mean = (xs: Array<number>): number =>
  xs.reduce((a, b) => a + b, 0) / xs.length;

export const scorable = (qs: Array<Scored>): Array<{ p: number; o: 0 | 1 }> => {
  const out: Array<{ p: number; o: 0 | 1 }> = [];
  for (const q of qs) {
    if (q.forecast === null) {
      continue;
    }
    if (q.outcome === "yes") {
      out.push({ p: q.forecast, o: 1 });
    } else if (q.outcome === "no") {
      out.push({ p: q.forecast, o: 0 });
    }
  }
  return out;
};

export const calibrate = (qs: Array<Scored>, binCount = 10): Scores => {
  const s = scorable(qs);
  const n = s.length;
  const bins: Array<Bin> = [];
  for (let i = 0; i < binCount; i += 1) {
    const lo = i / binCount;
    const hi = (i + 1) / binCount;
    const inBin = s.filter(
      (x) => x.p >= lo && (x.p < hi || (i === binCount - 1 && x.p <= hi))
    );
    bins.push({
      lo,
      hi,
      count: inBin.length,
      meanForecast: inBin.length ? mean(inBin.map((x) => x.p)) : null,
      hitRate: inBin.length ? mean(inBin.map((x) => x.o)) : null,
    });
  }
  if (n === 0) {
    return {
      n,
      brier: null,
      baseRate: null,
      baselineBrier: null,
      skill: null,
      bins,
      enough: false,
    };
  }
  const brier = mean(s.map((x) => (x.p - x.o) ** 2));
  const baseRate = mean(s.map((x) => x.o));
  const baselineBrier = baseRate * (1 - baseRate);
  const skill = baselineBrier > 0 ? 1 - brier / baselineBrier : null;
  return {
    n,
    brier,
    baseRate,
    baselineBrier,
    skill,
    bins,
    enough: n >= ENOUGH,
  };
};

// Misses first: the biggest squared errors, for the weekly review.
export const misses = <T extends Scored>(
  qs: Array<T>,
  limit = 10
): Array<T & { error: number }> =>
  qs
    .flatMap((q) => {
      if (q.forecast === null || (q.outcome !== "yes" && q.outcome !== "no")) {
        return [];
      }
      const o = q.outcome === "yes" ? 1 : 0;
      return [{ ...q, error: (q.forecast - o) ** 2 }];
    })
    .toSorted((a, b) => b.error - a.error)
    .slice(0, limit);
