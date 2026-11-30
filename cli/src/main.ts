// brierbook CLI: a thin client over the REST API.
// Every command prints JSON with --json, so agents and pipes can use it.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { parseForecast } from "../../src/core/question";

const HELP = `brierbook — ask questions tied to your work, forecast before the recommendation, resolve later.

Usage:
  brierbook new <title> --by YYYY-MM-DD [--context TEXT|-] [--tag T]... [--link URL]...
  brierbook new --json < question.json
  brierbook ls [--status awaiting_forecast|open|due|resolved] [--tag T] [--limit N]
  brierbook show <id>
  brierbook edit <id> [--title T] [--context TEXT|-] [--by DATE] [--tag T]... [--link URL]...
                       (no flags: opens $EDITOR)
  brierbook p <id> <probability>          e.g. 0.7, 70%, 70  (human token only)
  brierbook resolve <id> yes|no|annulled|reopen [--note TEXT]
  brierbook due                           questions whose resolve date has come
  brierbook cal [--tag T]                 calibration and the biggest misses
  brierbook rm <id>                       (human token only)

Options:
  --json     print raw JSON
  -h --help  show this help

Config: BRIERBOOK_URL and BRIERBOOK_TOKEN, or ~/.config/brierbook/config.json {"url", "token"}.`;

interface Config {
  url: string;
  token: string;
}

function loadConfig(): Config {
  let file: Partial<Config> = {};
  const path = join(
    process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
    "brierbook",
    "config.json"
  );
  try {
    file = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    // no config file
  }
  const url = process.env.BRIERBOOK_URL ?? file.url;
  const token = process.env.BRIERBOOK_TOKEN ?? file.token;
  if (!url || !token) {
    fail(`set BRIERBOOK_URL and BRIERBOOK_TOKEN, or write ${path}`);
  }
  return { url: url.replace(/\/$/, ""), token };
}

function fail(msg: string, code = 1): never {
  process.stderr.write(`brierbook: ${msg}\n`);
  process.exit(code);
}

async function api(
  cfg: Config,
  method: string,
  path: string,
  body?: unknown
): Promise<unknown> {
  const res = await fetch(cfg.url + path, {
    method,
    headers: {
      authorization: `Bearer ${cfg.token}`,
      ...(body ? { "content-type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) {
    return null;
  }
  const text = await res.text();
  let data: unknown = text;
  try {
    data = JSON.parse(text);
  } catch {
    // keep text
  }
  if (!res.ok) {
    const d = data as { error?: string; fields?: Record<string, string> };
    const fields = d?.fields
      ? ` (${Object.entries(d.fields)
          .map(([k, v]) => `${k}: ${v}`)
          .join("; ")})`
      : "";
    fail(
      `${res.status} ${d?.error ?? text}${fields}`,
      res.status === 404 ? 3 : 2
    );
  }
  return data;
}

function readStdin(): string {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

interface Q {
  id: number;
  title: string;
  context: string;
  links: Array<string>;
  tags: Array<string>;
  resolveBy: string;
  forecast: number | null;
  outcome: string | null;
  resolutionNote: string;
  status: string;
  createdBy: string;
}

const pct = (p: number | null) =>
  p === null ? "  —" : `${Math.round(p * 100)}%`.padStart(4);

function line(q: Q): string {
  const out = q.outcome ? ` → ${q.outcome}` : "";
  const tags = q.tags.length ? `  [${q.tags.join(" ")}]` : "";
  return `${String(q.id).padStart(4)}  ${pct(q.forecast)}  ${q.resolveBy}  ${q.title}${out}${tags}`;
}

function detail(q: Q): string {
  return [
    `#${q.id} ${q.title}`,
    `status:     ${q.status}`,
    `forecast:   ${q.forecast === null ? "(none yet)" : pct(q.forecast).trim()}`,
    `resolve by: ${q.resolveBy}`,
    q.outcome
      ? `outcome:    ${q.outcome}${q.resolutionNote ? ` — ${q.resolutionNote}` : ""}`
      : null,
    q.tags.length ? `tags:       ${q.tags.join(" ")}` : null,
    q.links.length
      ? `links:\n${q.links.map((l) => `  ${l}`).join("\n")}`
      : null,
    `created by: ${q.createdBy}`,
    q.context ? `\n${q.context}` : null,
  ]
    .filter((x) => x !== null)
    .join("\n");
}

function editInEditor(q: Q): Record<string, unknown> {
  const dir = mkdtempSync(join(tmpdir(), "brierbook-"));
  const file = join(dir, `question-${q.id}.json`);
  const editable = {
    title: q.title,
    resolveBy: q.resolveBy,
    tags: q.tags,
    links: q.links,
    context: q.context,
  };
  writeFileSync(file, `${JSON.stringify(editable, null, 2)}\n`);
  const editor = process.env.VISUAL ?? process.env.EDITOR ?? "vi";
  const r = spawnSync(editor, [file], { stdio: "inherit", shell: true });
  if (r.status !== 0) {
    fail("editor exited with an error");
  }
  try {
    return JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    fail(`could not parse ${file}: ${(error as Error).message}`);
  }
}

async function main(argv: Array<string>) {
  const { values: o, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      json: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      by: { type: "string" },
      context: { type: "string" },
      title: { type: "string" },
      tag: { type: "string", multiple: true },
      link: { type: "string", multiple: true },
      status: { type: "string" },
      limit: { type: "string" },
      note: { type: "string" },
    },
  });
  const [cmd, ...args] = positionals;
  if (o.help || !cmd) {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  const cfg = loadConfig();
  const print = (data: unknown, human: () => string) =>
    process.stdout.write(
      `${o.json ? JSON.stringify(data, null, 2) : human()}\n`
    );
  const ctx = () => (o.context === "-" ? readStdin() : o.context);
  const id = () => {
    const n = Number(args[0]);
    if (!Number.isInteger(n) || n <= 0) {
      fail("give a question id");
    }
    return n;
  };

  switch (cmd) {
    case "new": {
      const input =
        o.json && !args.length
          ? JSON.parse(readStdin())
          : {
              title: args.join(" "),
              resolveBy: o.by,
              context: ctx(),
              tags: o.tag,
              links: o.link,
            };
      const q = (await api(cfg, "POST", "/api/questions", input)) as Q;
      return print(
        q,
        () =>
          `created #${q.id}  (resolve by ${q.resolveBy}; waiting for your forecast)`
      );
    }
    case "ls":
    case "due": {
      const qs = new URLSearchParams();
      const status = cmd === "due" ? "due" : o.status;
      if (status) {
        qs.set("status", status);
      }
      if (o.tag?.[0]) {
        qs.set("tag", o.tag[0]);
      }
      if (o.limit) {
        qs.set("limit", o.limit);
      }
      const list = (await api(cfg, "GET", `/api/questions?${qs}`)) as Array<Q>;
      return print(list, () =>
        list.length ? list.map(line).join("\n") : "(none)"
      );
    }
    case "show": {
      const q = (await api(cfg, "GET", `/api/questions/${id()}`)) as Q;
      return print(q, () => detail(q));
    }
    case "edit": {
      const n = id();
      const any = o.title ?? o.context ?? o.by ?? o.tag ?? o.link;
      const patch =
        any === undefined
          ? editInEditor((await api(cfg, "GET", `/api/questions/${n}`)) as Q)
          : {
              title: o.title,
              context: ctx(),
              resolveBy: o.by,
              tags: o.tag,
              links: o.link,
            };
      const q = (await api(cfg, "PATCH", `/api/questions/${n}`, patch)) as Q;
      return print(q, () => detail(q));
    }
    case "p":
    case "forecast": {
      const n = id();
      const p = parseForecast(args[1] ?? "");
      if (p === null) {
        fail("give a probability like 0.7, 70% or 70");
      }
      const q = (await api(cfg, "PUT", `/api/questions/${n}/forecast`, {
        forecast: p,
      })) as Q;
      return print(q, () => `#${q.id} forecast ${pct(q.forecast).trim()}`);
    }
    case "resolve": {
      const n = id();
      const word = args[1];
      if (!["yes", "no", "annulled", "reopen"].includes(word ?? "")) {
        fail("outcome must be yes, no, annulled or reopen");
      }
      const outcome = word === "reopen" ? null : word;
      const q = (await api(cfg, "POST", `/api/questions/${n}/resolve`, {
        outcome,
        note: o.note ?? "",
      })) as Q;
      return print(q, () => `#${q.id} ${q.outcome ?? "reopened"}`);
    }
    case "cal": {
      const qs = o.tag?.[0] ? `?tag=${encodeURIComponent(o.tag[0])}` : "";
      const r = (await api(cfg, "GET", `/api/calibration${qs}`)) as {
        n: number;
        brier: number | null;
        baselineBrier: number | null;
        skill: number | null;
        enough: boolean;
        bins: Array<{
          lo: number;
          hi: number;
          count: number;
          hitRate: number | null;
        }>;
        misses: Array<Q & { error: number }>;
      };
      return print(r, () => {
        const f = (x: number | null) => (x === null ? "—" : x.toFixed(3));
        const head = [
          `resolved with a forecast: ${r.n}${r.enough ? "" : "  (under 100: read the misses, do not trust the numbers yet)"}`,
          `Brier ${f(r.brier)}  vs always-the-base-rate ${f(r.baselineBrier)}  skill ${f(r.skill)}`,
          "",
          "forecast   n   came true",
          ...r.bins
            .filter((b) => b.count)
            .map(
              (b) =>
                `${
                  `${Math.round(b.lo * 100)}-${Math.round(b.hi * 100)}%`.padEnd(
                    9
                  ) + String(b.count).padStart(4)
                }   ${b.hitRate === null ? "—" : `${Math.round(b.hitRate * 100)}%`}`
            ),
        ];
        const miss = r.misses.length
          ? ["", "biggest misses:", ...r.misses.map(line)]
          : [];
        return [...head, ...miss].join("\n");
      });
    }
    case "rm": {
      await api(cfg, "DELETE", `/api/questions/${id()}`);
      return print({ deleted: Number(args[0]) }, () => `deleted #${args[0]}`);
    }
    default: {
      fail(`unknown command: ${cmd}\n\n${HELP}`);
    }
  }
}

main(process.argv.slice(2)).catch((error) => fail((error as Error).message));
