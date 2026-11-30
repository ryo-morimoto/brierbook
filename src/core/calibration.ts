import type { Outcome } from "./question";

export interface Scored {
  forecast: number | null;
  outcome: Outcome | null;
}

export interface Bin {
  lo: number; // inclusive
  hi: number; // exclusive, except the last bin which includes 1
  count: number;
  meanForecast: number | null;
  hitRate: number | null;
}

export interface Calibration {
  n: number; // resolved yes/no questions with a forecast
  brier: number | null; // mean squared error of the forecast
  baseRate: number | null; // share of "yes"
  baselineBrier: number | null; // Brier of always answering the base rate: p(1-p)
  skill: number | null; // 1 - brier / baselineBrier; > 0 means better than the base rate
  bins: Array<Bin>;
  // Fewer than this many scored questions: read the misses, do not trust the numbers.
  enough: boolean;
}

export const ENOUGH = 100;

export function scorable(qs: Array<Scored>): Array<{ p: number; o: 0 | 1 }> {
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
}

export function calibrate(qs: Array<Scored>, binCount = 10): Calibration {
  const s = scorable(qs);
  const n = s.length;
  const bins: Array<Bin> = [];
  for (let i = 0; i < binCount; i++) {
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
}

// Misses first: the biggest squared errors, for the weekly review.
export function misses<T extends Scored>(
  qs: Array<T>,
  limit = 10
): Array<T & { error: number }> {
  return qs
    .flatMap((q) => {
      if (q.forecast === null || (q.outcome !== "yes" && q.outcome !== "no")) {
        return [];
      }
      const o = q.outcome === "yes" ? 1 : 0;
      return [{ ...q, error: (q.forecast - o) ** 2 }];
    })
    .sort((a, b) => b.error - a.error)
    .slice(0, limit);
}

function mean(xs: Array<number>): number {
  return xs.reduce((a, b) => a + b, 0) / xs.length;
}
