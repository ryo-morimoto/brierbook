import { Link } from "@void/react";

import { Shell, percent } from "../src/web/shell";
import type { Props } from "./calibration.server";

const fixed = (x: number | null): string => (x === null ? "—" : x.toFixed(3));

export default function CalibrationPage({ report, tag }: Props) {
  const bins = report.bins.filter((b) => b.count > 0);
  return (
    <Shell>
      <h1>Calibration{tag === null ? "" : ` · ${tag}`}</h1>
      <section className="card">
        <div className="row">
          <span className="big">{fixed(report.brier)}</span>
          <span className="note">
            Brier (lower is better) vs {fixed(report.baselineBrier)} for always
            answering the base rate
          </span>
        </div>
        <p className="note">
          {report.n} resolved with a forecast
          {report.enough
            ? ""
            : " · under 100: read the misses, do not trust the numbers yet"}
        </p>
      </section>

      <h2>When you said…, it came true</h2>
      {bins.length === 0 ? (
        <p className="note">No resolved forecasts yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>you said</th>
              <th>n</th>
              <th>came true</th>
            </tr>
          </thead>
          <tbody>
            {bins.map((b) => (
              <tr key={b.lo}>
                <td>
                  {Math.round(b.lo * 100)}–{Math.round(b.hi * 100)}%
                </td>
                <td>{b.count}</td>
                <td className="barcell">
                  {percent(b.hitRate)}
                  <div
                    className="barfill"
                    style={{ width: `${Math.round((b.hitRate ?? 0) * 100)}%` }}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      <h2>Biggest misses</h2>
      {report.misses.length === 0 ? (
        <p className="note">No misses yet.</p>
      ) : (
        <ul className="list">
          {report.misses.map((q) => (
            <li key={q.id}>
              <span className="p">{percent(q.forecast)}</span>
              <Link href={`/q/${q.id}`}>{q.title}</Link>
              <span className="note">{q.outcome}</span>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
