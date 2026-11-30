import { Link, action } from "@void/react";
import { useState } from "react";

import type { Question } from "../src/core/schema";
import { Shell, percent } from "../src/web/shell";
import type { Props } from "./index.server";

const PICKS = [10, 20, 30, 40, 50, 60, 70, 80, 90];

const Awaiting = ({ q }: { q: Question }) => {
  const [busy, setBusy] = useState(false);
  const pick = async (p: number) => {
    setBusy(true);
    await action("/?forecast", {
      method: "POST",
      data: { id: q.id, forecast: p / 100 },
    });
    setBusy(false);
  };
  return (
    <article className="card">
      <Link href={`/q/${q.id}`} className="title">
        {q.title}
      </Link>
      <div className="meta">
        <span>by {q.resolveBy}</span>
        {q.tags.map((t) => (
          <span className="tag" key={t}>
            {t}
          </span>
        ))}
      </div>
      {q.context.length > 0 && (
        <details>
          <summary>context</summary>
          <p className="context">{q.context}</p>
        </details>
      )}
      <div
        className="picks"
        aria-label="Your probability that the answer is yes"
      >
        {PICKS.map((p) => (
          <button
            type="button"
            key={p}
            disabled={busy}
            onClick={() => {
              pick(p).catch(() => {
                setBusy(false);
              });
            }}
          >
            {p}
          </button>
        ))}
      </div>
    </article>
  );
};

export default function Home({ awaiting, open, dueCount }: Props) {
  return (
    <Shell>
      <h2>Waiting for your forecast</h2>
      {awaiting.length === 0 ? (
        <p className="note">
          Nothing to forecast. Your agent adds questions here before it
          recommends.
        </p>
      ) : (
        awaiting.map((q) => <Awaiting q={q} key={q.id} />)
      )}
      <h2>Open</h2>
      {open.length === 0 ? (
        <p className="note">No open questions.</p>
      ) : (
        <ul className="list">
          {open.map((q) => (
            <li key={q.id}>
              <span className="p">{percent(q.forecast)}</span>
              <Link href={`/q/${q.id}`}>{q.title}</Link>
              <span className="note">{q.resolveBy}</span>
            </li>
          ))}
        </ul>
      )}
      <p className="gray">
        <Link href="/due">{dueCount} to resolve</Link>
        <Link href="/calibration">calibration</Link>
      </p>
    </Shell>
  );
}
