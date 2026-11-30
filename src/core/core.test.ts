import { describe, expect, it } from "vite-plus/test";

import { CliConfig, resourcesFor, roleForScope } from "./auth";
import { calibrate, misses } from "./calibration";
import { parseForecast, statusOf } from "./question";
import { ForecastInput, NewQuestion, QuestionPatch } from "./schema";

const failedFields = (r: {
  error?: { issues: Array<{ path: Array<PropertyKey> }> };
}): Array<string> =>
  [
    ...new Set((r.error?.issues ?? []).map((i) => String(i.path[0]))),
  ].toSorted();

describe("statusOf", () => {
  const base = {
    forecast: null,
    outcome: null,
    resolveBy: "2026-12-28",
  } as const;
  it("waits for a forecast before the resolve date", () => {
    expect(statusOf(base, "2026-12-01")).toBe("awaiting_forecast");
  });
  it("is open once forecast", () => {
    expect(statusOf({ ...base, forecast: 0.7 }, "2026-12-01")).toBe("open");
  });
  it("is due on the resolve date, even without a forecast", () => {
    expect(statusOf({ ...base, forecast: 0.7 }, "2026-12-28")).toBe("due");
    expect(statusOf(base, "2026-12-29")).toBe("due");
  });
  it("is resolved once an outcome exists", () => {
    expect(statusOf({ ...base, outcome: "annulled" }, "2027-01-01")).toBe(
      "resolved"
    );
  });
});

describe("schemas", () => {
  it("accepts a minimal question", () => {
    expect(
      NewQuestion.safeParse({
        title: "Will PR #12 merge without rework?",
        resolveBy: "2026-12-28",
      }).success
    ).toBe(true);
  });
  it("rejects multi-line titles, bad dates, bad links and bad tags", () => {
    const r = NewQuestion.safeParse({
      title: "a\nb",
      resolveBy: "2026-02-30",
      links: ["not a url"],
      tags: ["Reading Keep"],
    });
    expect(failedFields(r)).toEqual(["links", "resolveBy", "tags", "title"]);
  });
  it("validates only the fields present in a patch", () => {
    expect(QuestionPatch.safeParse({ context: "more context" }).success).toBe(
      true
    );
    expect(failedFields(QuestionPatch.safeParse({ title: " " }))).toEqual([
      "title",
    ]);
  });
  it("reads a forecast as a number or a percentage", () => {
    expect(ForecastInput.parse({ forecast: "70%" }).forecast).toBeCloseTo(0.7);
    expect(ForecastInput.parse({ forecast: 0.2 }).forecast).toBe(0.2);
    expect(failedFields(ForecastInput.safeParse({ forecast: 1.5 }))).toEqual([
      "forecast",
    ]);
  });
});

describe("parseForecast", () => {
  it.each([
    ["0.7", 0.7],
    ["70%", 0.7],
    ["70", 0.7],
    ["1", 1],
    ["0", 0],
  ])("%s -> %s", (s, p) => {
    expect(parseForecast(s)).toBeCloseTo(p);
  });
  it.each(["abc", "150%", "-0.1"])("rejects %s", (s) => {
    expect(parseForecast(s)).toBeNull();
  });
});

describe("calibrate", () => {
  it("returns nulls with no data", () => {
    const c = calibrate([]);
    expect(c.n).toBe(0);
    expect(c.brier).toBeNull();
    expect(c.bins).toHaveLength(10);
  });
  it("ignores unforecast, open and annulled questions", () => {
    const c = calibrate([
      { forecast: null, outcome: "yes" },
      { forecast: 0.5, outcome: null },
      { forecast: 0.5, outcome: "annulled" },
      { forecast: 0.8, outcome: "yes" },
    ]);
    expect(c.n).toBe(1);
    expect(c.brier).toBeCloseTo(0.04);
  });
  it("compares Brier with the base-rate baseline", () => {
    // base rate 0.75 -> baseline 0.1875; forecasts that discriminate beat it
    const c = calibrate([
      { forecast: 0.9, outcome: "yes" },
      { forecast: 0.9, outcome: "yes" },
      { forecast: 0.9, outcome: "yes" },
      { forecast: 0.2, outcome: "no" },
    ]);
    expect(c.baseRate).toBeCloseTo(0.75);
    expect(c.baselineBrier).toBeCloseTo(0.1875);
    expect(c.brier).toBeCloseTo((0.01 * 3 + 0.04) / 4);
    expect(c.skill).toBeGreaterThan(0);
    expect(c.enough).toBe(false);
    const top = c.bins.at(-1);
    expect(top?.count).toBe(3);
    expect(top?.hitRate).toBe(1);
  });
  it("puts a forecast of exactly 1 in the last bin", () => {
    expect(calibrate([{ forecast: 1, outcome: "yes" }]).bins[9].count).toBe(1);
  });
});

describe("misses", () => {
  it("orders by squared error, largest first", () => {
    const m = misses([
      { id: 1, forecast: 0.6, outcome: "no" },
      { id: 2, forecast: 0.95, outcome: "no" },
      { id: 3, forecast: 0.9, outcome: "yes" },
    ]);
    expect(m.map((x) => x.id)).toEqual([2, 1, 3]);
  });
});

describe("auth", () => {
  it("only a token with the forecast scope acts for the human", () => {
    expect(roleForScope("questions forecast offline_access")).toBe("human");
    expect(roleForScope("questions offline_access")).toBe("agent");
    expect(roleForScope(undefined)).toBe("agent");
  });

  it("keeps forecast out of MCP tokens", () => {
    const { mcp, api } = resourcesFor("https://b.example");
    expect(mcp.identifier).toBe("https://b.example/mcp");
    expect(mcp.allowedScopes).not.toContain("forecast");
    expect(api.allowedScopes).toContain("forecast");
  });

  it("reads the CLI config file", () => {
    expect(CliConfig.parse({ url: "https://b.example", expiresAt: 1 })).toEqual(
      {
        url: "https://b.example",
        expiresAt: 1,
      }
    );
    expect(CliConfig.safeParse({ expiresAt: "soon" }).success).toBe(false);
  });
});
