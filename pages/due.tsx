import { Link } from "@void/react";

import { Shell, percent } from "../src/web/shell";
import type { Props } from "./due.server";

export default function Due({ due }: Props) {
  return (
    <Shell>
      <h1>To resolve</h1>
      <p className="note">
        Your agent checks these on a schedule. Open one to resolve it yourself.
      </p>
      {due.length === 0 ? (
        <p className="note">Nothing to resolve.</p>
      ) : (
        <ul className="list">
          {due.map((q) => (
            <li key={q.id}>
              <span className="p">{percent(q.forecast)}</span>
              <Link href={`/q/${q.id}`}>{q.title}</Link>
              <span className="note">{q.resolveBy}</span>
            </li>
          ))}
        </ul>
      )}
    </Shell>
  );
}
