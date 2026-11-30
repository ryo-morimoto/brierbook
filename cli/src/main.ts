// brierbook CLI: a thin client over the REST API.
// Every command prints JSON with --json, so agents and pipes can use it.
// Exit codes: 0 ok, 1 usage or config, 2 API error, 3 not found.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";

import { z } from "zod";

import { parseForecast } from "../../src/core/question";
import { ApiError, Calibration, Question } from "../../src/core/schema";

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

// Declared with an explicit type so TypeScript narrows after a call.
const fail: (msg: string, code?: number) => never = (msg, code = 1) => {
  process.stderr.write(`brierbook: ${msg}\n`);
  process.exit(code);
};

const present = (s: string | null | undefined): s is string =>
  s !== undefined && s !== null && s !== "";

const messageOf = (error: unknown): string =>
  typeof error === "object" &&
  error !== null &&
  "message" in error &&
  typeof error.message === "string"
    ? error.message
    : String(error);

const JsonValue = z.json();
type Json = z.infer<typeof JsonValue>;

interface Config {
  url: string;
  token: string;
}

const ConfigFile = z.object({
  url: z.string().optional(),
  token: z.string().optional(),
});

const readSavedConfig = (file: string): z.infer<typeof ConfigFile> => {
  try {
    return ConfigFile.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return {};
  }
};

const loadConfig = (): Config => {
  const file = path.join(
    process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"),
    "brierbook",
    "config.json"
  );
  const saved = readSavedConfig(file);
  const url = process.env.BRIERBOOK_URL ?? saved.url;
  const token = process.env.BRIERBOOK_TOKEN ?? saved.token;
  if (!present(url) || !present(token)) {
    return fail(`set BRIERBOOK_URL and BRIERBOOK_TOKEN, or write ${file}`);
  }
  return { url: url.replace(/\/$/u, ""), token };
};

// The parsed reply, and the JSON as the server sent it (for --json).
interface Reply<T> {
  value: T;
  raw: Json;
}

const parseText = (text: string): Json | string => {
  try {
    return JsonValue.parse(JSON.parse(text));
  } catch {
    return text;
  }
};

const api = async <S extends z.ZodType>(
  cfg: Config,
  schema: S,
  method: string,
  route: string,
  body?: unknown
): Promise<Reply<z.output<S>>> => {
  const headers = new Headers({ authorization: `Bearer ${cfg.token}` });
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  const res = await fetch(cfg.url + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = res.status === 204 ? "null" : await res.text();
  const raw = parseText(text);
  if (!res.ok) {
    const err = ApiError.partial().safeParse(raw);
    const d = err.success ? err.data : {};
    const fields =
      d.fields === undefined
        ? ""
        : ` (${Object.entries(d.fields)
            .map(([k, v]) => `${k}: ${v}`)
            .join("; ")})`;
    return fail(
      `${res.status} ${d.error ?? text}${fields}`,
      res.status === 404 ? 3 : 2
    );
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    return fail(
      `unexpected response from ${method} ${route}: ${parsed.error.message}`,
      2
    );
  }
  return { value: parsed.data, raw };
};

const readStdin = (): string => {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
};

const pct = (p: number | null) =>
  p === null ? "  —" : `${Math.round(p * 100)}%`.padStart(4);

const line = (q: Question): string => {
  const out = present(q.outcome) ? ` → ${q.outcome}` : "";
  const tags = q.tags.length ? `  [${q.tags.join(" ")}]` : "";
  return `${String(q.id).padStart(4)}  ${pct(q.forecast)}  ${q.resolveBy}  ${q.title}${out}${tags}`;
};

const detail = (q: Question): string =>
  [
    `#${q.id} ${q.title}`,
    `status:     ${q.status}`,
    `forecast:   ${q.forecast === null ? "(none yet)" : pct(q.forecast).trim()}`,
    `resolve by: ${q.resolveBy}`,
    present(q.outcome)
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

const readJson = (text: string): Json => JsonValue.parse(JSON.parse(text));

const editInEditor = (q: Question): Json => {
  const dir = mkdtempSync(path.join(tmpdir(), "brierbook-"));
  const file = path.join(dir, `question-${q.id}.json`);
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
    return fail("editor exited with an error");
  }
  try {
    return readJson(readFileSync(file, "utf8"));
  } catch (error) {
    return fail(`could not parse ${file}: ${messageOf(error)}`);
  }
};

const parse = (argv: Array<string>) =>
  parseArgs({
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

interface Run {
  cmd: string;
  args: Array<string>;
  o: ReturnType<typeof parse>["values"];
  cfg: Config;
}

const print = (run: Run, data: unknown, human: () => string): void => {
  process.stdout.write(
    `${run.o.json === true ? JSON.stringify(data, null, 2) : human()}\n`
  );
};

const contextOption = (run: Run) =>
  run.o.context === "-" ? readStdin() : run.o.context;

const idArg = (run: Run): number => {
  const n = Number(run.args[0]);
  if (!Number.isInteger(n) || n <= 0) {
    return fail("give a question id");
  }
  return n;
};

const newCommand = async (run: Run): Promise<void> => {
  const input =
    run.o.json === true && run.args.length === 0
      ? readJson(readStdin())
      : {
          title: run.args.join(" "),
          resolveBy: run.o.by,
          context: contextOption(run),
          tags: run.o.tag,
          links: run.o.link,
        };
  const { value: q, raw } = await api(
    run.cfg,
    Question,
    "POST",
    "/api/questions",
    input
  );
  print(
    run,
    raw,
    () =>
      `created #${q.id}  (resolve by ${q.resolveBy}; waiting for your forecast)`
  );
};

const listCommand = async (run: Run): Promise<void> => {
  const qs = new URLSearchParams();
  const status = run.cmd === "due" ? "due" : run.o.status;
  if (present(status)) {
    qs.set("status", status);
  }
  const tag = run.o.tag?.[0];
  if (present(tag)) {
    qs.set("tag", tag);
  }
  if (present(run.o.limit)) {
    qs.set("limit", run.o.limit);
  }
  const { value: list, raw } = await api(
    run.cfg,
    z.array(Question),
    "GET",
    `/api/questions?${qs}`
  );
  print(run, raw, () => (list.length ? list.map(line).join("\n") : "(none)"));
};

const showCommand = async (run: Run): Promise<void> => {
  const { value: q, raw } = await api(
    run.cfg,
    Question,
    "GET",
    `/api/questions/${idArg(run)}`
  );
  print(run, raw, () => detail(q));
};

const editCurrent = async (run: Run, n: number): Promise<Json> => {
  const { value: current } = await api(
    run.cfg,
    Question,
    "GET",
    `/api/questions/${n}`
  );
  return editInEditor(current);
};

const editCommand = async (run: Run): Promise<void> => {
  const n = idArg(run);
  const { o } = run;
  const any = o.title ?? o.context ?? o.by ?? o.tag ?? o.link;
  const patch =
    any === undefined
      ? await editCurrent(run, n)
      : {
          title: o.title,
          context: contextOption(run),
          resolveBy: o.by,
          tags: o.tag,
          links: o.link,
        };
  const { value: q, raw } = await api(
    run.cfg,
    Question,
    "PATCH",
    `/api/questions/${n}`,
    patch
  );
  print(run, raw, () => detail(q));
};

const forecastCommand = async (run: Run): Promise<void> => {
  const n = idArg(run);
  const p = parseForecast(run.args[1] ?? "");
  if (p === null) {
    return fail("give a probability like 0.7, 70% or 70");
  }
  const { value: q, raw } = await api(
    run.cfg,
    Question,
    "PUT",
    `/api/questions/${n}/forecast`,
    { forecast: p }
  );
  print(run, raw, () => `#${q.id} forecast ${pct(q.forecast).trim()}`);
};

const resolveCommand = async (run: Run): Promise<void> => {
  const n = idArg(run);
  const [, word] = run.args;
  if (
    word !== "yes" &&
    word !== "no" &&
    word !== "annulled" &&
    word !== "reopen"
  ) {
    return fail("outcome must be yes, no, annulled or reopen");
  }
  const { value: q, raw } = await api(
    run.cfg,
    Question,
    "POST",
    `/api/questions/${n}/resolve`,
    { outcome: word === "reopen" ? null : word, note: run.o.note ?? "" }
  );
  print(run, raw, () => `#${q.id} ${q.outcome ?? "reopened"}`);
};

const fixed3 = (x: number | null) => (x === null ? "—" : x.toFixed(3));

const calibrationText = (r: Calibration): string => {
  const head = [
    `resolved with a forecast: ${r.n}${r.enough ? "" : "  (under 100: read the misses, do not trust the numbers yet)"}`,
    `Brier ${fixed3(r.brier)}  vs always-the-base-rate ${fixed3(r.baselineBrier)}  skill ${fixed3(r.skill)}`,
    "",
    "forecast   n   came true",
    ...r.bins
      .filter((b) => b.count)
      .map(
        (b) =>
          `${
            `${Math.round(b.lo * 100)}-${Math.round(b.hi * 100)}%`.padEnd(9) +
            String(b.count).padStart(4)
          }   ${b.hitRate === null ? "—" : `${Math.round(b.hitRate * 100)}%`}`
      ),
  ];
  const miss = r.misses.length
    ? ["", "biggest misses:", ...r.misses.map(line)]
    : [];
  return [...head, ...miss].join("\n");
};

const calibrationCommand = async (run: Run): Promise<void> => {
  const tag = run.o.tag?.[0];
  const qs = present(tag) ? `?tag=${encodeURIComponent(tag)}` : "";
  const { value: r, raw } = await api(
    run.cfg,
    Calibration,
    "GET",
    `/api/calibration${qs}`
  );
  print(run, raw, () => calibrationText(r));
};

const removeCommand = async (run: Run): Promise<void> => {
  await api(run.cfg, z.null(), "DELETE", `/api/questions/${idArg(run)}`);
  print(run, { deleted: Number(run.args[0]) }, () => `deleted #${run.args[0]}`);
};

const COMMANDS = new Map<string, (run: Run) => Promise<void>>([
  ["new", newCommand],
  ["ls", listCommand],
  ["due", listCommand],
  ["show", showCommand],
  ["edit", editCommand],
  ["p", forecastCommand],
  ["forecast", forecastCommand],
  ["resolve", resolveCommand],
  ["cal", calibrationCommand],
  ["rm", removeCommand],
]);

const main = async (argv: Array<string>): Promise<void> => {
  const { values: o, positionals } = parse(argv);
  const [cmd, ...args] = positionals;
  if (o.help === true || cmd === undefined || cmd === "") {
    process.stdout.write(`${HELP}\n`);
    return;
  }
  const cfg = loadConfig();
  const command = COMMANDS.get(cmd);
  if (command === undefined) {
    return fail(`unknown command: ${cmd}\n\n${HELP}`);
  }
  await command({ cmd, args, o, cfg });
};

try {
  await main(process.argv.slice(2));
} catch (error) {
  fail(messageOf(error));
}
