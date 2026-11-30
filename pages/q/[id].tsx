import { Form, Link, action, useForm } from "@void/react";
import { useState } from "react";

import { Shell, percent } from "../../src/web/shell";
import type { Props } from "./[id].server";

const Forecast = ({ id, current }: { id: string; current: number | null }) => {
  const [value, setValue] = useState(
    current === null ? 50 : Math.round(current * 100)
  );
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await action("/q/[id]?forecast", {
      method: "POST",
      params: { id },
      data: { forecast: value / 100 },
    });
    setBusy(false);
  };
  return (
    <section className="card">
      <div className="row">
        <span className="big">{value}%</span>
        <span className="note">
          your probability that the answer is yes
          {current === null ? "" : ` (saved: ${percent(current)})`}
        </span>
      </div>
      <input
        type="range"
        min={1}
        max={99}
        value={value}
        aria-label="Probability"
        onChange={(e) => {
          setValue(Number(e.target.value));
        }}
      />
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => {
            save().catch(() => {
              setBusy(false);
            });
          }}
        >
          Save forecast
        </button>
      </div>
    </section>
  );
};

const Resolve = ({ id, outcome }: { id: string; outcome: string | null }) => {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const send = async (o: "yes" | "no" | "annulled" | null) => {
    setBusy(true);
    await action("/q/[id]?resolve", {
      method: "POST",
      params: { id },
      data: { outcome: o, note },
    });
    setBusy(false);
  };
  return (
    <section className="card">
      <label htmlFor="note">Evidence</label>
      <input
        id="note"
        value={note}
        placeholder="PR merged without rework, …"
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="row" style={{ marginTop: 10 }}>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            send("yes").catch(() => {
              setBusy(false);
            });
          }}
        >
          Yes
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            send("no").catch(() => {
              setBusy(false);
            });
          }}
        >
          No
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            send("annulled").catch(() => {
              setBusy(false);
            });
          }}
        >
          Annul
        </button>
        {outcome !== null && (
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              send(null).catch(() => {
                setBusy(false);
              });
            }}
          >
            Reopen
          </button>
        )}
      </div>
    </section>
  );
};

export default function QuestionPage({ q }: Props) {
  const id = String(q.id);
  const form = useForm(
    "/q/[id]?update",
    {
      title: q.title,
      resolveBy: q.resolveBy,
      context: q.context,
      tags: q.tags.join(" "),
      links: q.links.join("\n"),
    },
    { params: { id } }
  );
  return (
    <Shell>
      <p className="note">
        <Link href="/">← back</Link> · #{q.id} · {q.status.replace("_", " ")} ·
        created by {q.createdBy}
      </p>
      <h1>{q.title}</h1>
      <div className="meta">
        <span>resolve by {q.resolveBy}</span>
        {q.outcome !== null && (
          <span>
            outcome: {q.outcome}
            {q.resolutionNote ? ` — ${q.resolutionNote}` : ""}
          </span>
        )}
      </div>
      {q.context.length > 0 && <p className="context">{q.context}</p>}
      {q.links.length > 0 && (
        <ul className="note">
          {q.links.map((l) => (
            <li key={l}>
              <a href={l}>{l}</a>
            </li>
          ))}
        </ul>
      )}

      {q.outcome === null && (
        <>
          <h2>Forecast</h2>
          <Forecast id={id} current={q.forecast} />
        </>
      )}

      <h2>Resolve</h2>
      <Resolve id={id} outcome={q.outcome} />

      <h2>Edit</h2>
      <Form form={form} method="post" className="card">
        <label htmlFor="title">Title</label>
        <input
          id="title"
          name="title"
          value={form.data.title}
          onChange={(e) => {
            form.setData("title", e.target.value);
          }}
        />
        <label htmlFor="resolveBy">Resolve by</label>
        <input
          id="resolveBy"
          type="date"
          name="resolveBy"
          value={form.data.resolveBy}
          onChange={(e) => {
            form.setData("resolveBy", e.target.value);
          }}
        />
        <label htmlFor="tags">Tags (space separated)</label>
        <input
          id="tags"
          name="tags"
          value={form.data.tags}
          onChange={(e) => {
            form.setData("tags", e.target.value);
          }}
        />
        <label htmlFor="links">Links (one per line)</label>
        <textarea
          id="links"
          name="links"
          value={form.data.links}
          onChange={(e) => {
            form.setData("links", e.target.value);
          }}
        />
        <label htmlFor="context">Context</label>
        <textarea
          id="context"
          name="context"
          value={form.data.context}
          onChange={(e) => {
            form.setData("context", e.target.value);
          }}
        />
        <div className="row" style={{ marginTop: 12 }}>
          <button
            type="submit"
            className="primary"
            disabled={form.pending || !form.hasChanges}
          >
            Save
          </button>
          {form.recentlySuccessful && <span className="note">saved</span>}
        </div>
      </Form>
    </Shell>
  );
}
