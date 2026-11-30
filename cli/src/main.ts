// brierbook CLI: a thin client over the REST API.
// Every command prints JSON with --json, so agents and pipes can use it.
// Exit codes: 0 ok, 1 usage or config, 2 API error, 3 not found.
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { parseArgs } from "node:util";

import { z } from "zod";

import {
  AuthServerMetadata,
  CLI_SCOPES,
  CliConfig,
  ClientRegistration,
  DEVICE_CODE_GRANT,
  DeviceCode,
  OAuthError,
  ProtectedResourceMetadata,
  TokenResponse,
} from "../../src/core/auth";
import { parseForecast } from "../../src/core/question";
import { ApiError, Calibration, Question } from "../../src/core/schema";

const HELP = `brierbook — ask questions tied to your work, forecast before the recommendation, resolve later.

Usage:
  brierbook login <url>                   sign in through the browser (saves a token)
  brierbook logout                        forget the saved token
  brierbook new <title> --by YYYY-MM-DD [--context TEXT|-] [--tag T]... [--link URL]...
  brierbook new --json < question.json
  brierbook ls [--status awaiting_forecast|open|due|resolved] [--tag T] [--limit N]
  brierbook show <id>
  brierbook edit <id> [--title T] [--context TEXT|-] [--by DATE] [--tag T]... [--link URL]...
                       (no flags: opens $EDITOR)
  brierbook p <id> <probability>          e.g. 0.7, 70%, 70  (you only, not agents)
  brierbook resolve <id> yes|no|annulled|reopen [--note TEXT]
  brierbook due                           questions whose resolve date has come
  brierbook cal [--tag T]                 calibration and the biggest misses
  brierbook rm <id>                       (you only, not agents)

Options:
  --json     print raw JSON
  -h --help  show this help

Config: \`brierbook login <url>\` saves ~/.config/brierbook/config.json (mode 0600).
BRIERBOOK_URL and BRIERBOOK_TOKEN (a static token, for CI) override it.`;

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

// What a command needs to call the API. `login` is set when the token came from
// `brierbook login`, so it can be refreshed.
interface Config {
  url: string;
  token: string;
  login: CliConfig | null;
}

const configFile = (): string =>
  path.join(
    process.env.XDG_CONFIG_HOME ?? path.join(homedir(), ".config"),
    "brierbook",
    "config.json"
  );

const readSavedConfig = (): CliConfig => {
  try {
    return CliConfig.parse(JSON.parse(readFileSync(configFile(), "utf8")));
  } catch {
    return {};
  }
};

// Only the owner can read it: it holds a refresh token.
const saveConfig = (config: CliConfig): void => {
  const file = configFile();
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  chmodSync(file, 0o600);
};

const trimUrl = (url: string): string => url.replace(/\/+$/u, "");

const loadConfig = (): Config => {
  const saved = readSavedConfig();
  const rawUrl = process.env.BRIERBOOK_URL ?? saved.url;
  if (!present(rawUrl)) {
    return fail("run `brierbook login <url>` first, or set BRIERBOOK_URL");
  }
  const url = trimUrl(rawUrl);
  const fixed = process.env.BRIERBOOK_TOKEN ?? saved.token;
  if (present(fixed)) {
    return { url, token: fixed, login: null };
  }
  const sameServer = saved.url === undefined || trimUrl(saved.url) === url;
  if (present(saved.accessToken) && sameServer) {
    return { url, token: saved.accessToken, login: saved };
  }
  return fail(`not signed in to ${url}: run \`brierbook login ${url}\``);
};

const parseText = (text: string): Json | string => {
  try {
    return JsonValue.parse(JSON.parse(text));
  } catch {
    return text;
  }
};

// ---- Signing in (OAuth 2.0 device authorization, RFC 8628, against Better Auth) ----

const getJson = async <S extends z.ZodType>(
  url: string,
  schema: S
): Promise<z.output<S>> => {
  const res = await fetch(url, { headers: { accept: "application/json" } });
  if (!res.ok) {
    return fail(`${res.status} from ${url}`);
  }
  const parsed = schema.safeParse(await res.json());
  return parsed.success
    ? parsed.data
    : fail(`unexpected response from ${url}: ${parsed.error.message}`);
};

// The REST API's resource metadata names its authorization server (RFC 9728), whose
// metadata sits at the issuer path inserted after /.well-known/ (RFC 8414 §3.1).
const discover = async (url: string) => {
  const resource = await getJson(
    `${url}/.well-known/oauth-protected-resource/api`,
    ProtectedResourceMetadata
  );
  const [issuer = url] = resource.authorization_servers;
  const { origin, pathname } = new URL(issuer);
  const suffix = pathname === "/" ? "" : trimUrl(pathname);
  const metadata = await getJson(
    `${origin}/.well-known/oauth-authorization-server${suffix}`,
    AuthServerMetadata
  );
  return { resource: resource.resource, metadata };
};

// POST a form, as the token and device endpoints expect.
const postForm = async (url: string, form: Record<string, string>) => {
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      accept: "application/json",
    },
    body: new URLSearchParams(form),
  });
  return { ok: res.ok, status: res.status, body: parseText(await res.text()) };
};

const oauthErrorText = (body: unknown, status: number): string => {
  const err = OAuthError.safeParse(body);
  return err.success
    ? `${err.data.error}${err.data.error_description === undefined ? "" : `: ${err.data.error_description}`}`
    : `HTTP ${status}`;
};

// A public native client for this CLI, registered once per server (RFC 7591).
const registerClient = async (
  metadata: AuthServerMetadata,
  resource: string
): Promise<string> => {
  if (metadata.registration_endpoint === undefined) {
    return fail("this server does not allow client registration");
  }
  const res = await fetch(metadata.registration_endpoint, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      client_name: "brierbook CLI",
      application_type: "native",
      token_endpoint_auth_method: "none",
      grant_types: [DEVICE_CODE_GRANT, "refresh_token"],
      scope: CLI_SCOPES.join(" "),
      resources: [resource],
    }),
  });
  const body = parseText(await res.text());
  const parsed = ClientRegistration.safeParse(body);
  return res.ok && parsed.success
    ? parsed.data.client_id
    : fail(`could not register the CLI: ${oauthErrorText(body, res.status)}`);
};

const toSaved = (
  url: string,
  clientId: string,
  tokens: TokenResponse,
  previous?: CliConfig
): CliConfig => ({
  url,
  clientId,
  accessToken: tokens.access_token,
  refreshToken: tokens.refresh_token ?? previous?.refreshToken,
  expiresAt:
    tokens.expires_in === undefined
      ? undefined
      : Date.now() + tokens.expires_in * 1000,
});

const OPENERS = new Map([
  ["darwin", "open"],
  ["win32", "explorer"],
]);

const openBrowser = (url: string): void => {
  const opener = OPENERS.get(process.platform) ?? "xdg-open";
  try {
    const child = spawn(opener, [url], { stdio: "ignore", detached: true });
    child.on("error", () => {
      // No browser here: the printed URL is enough.
    });
    child.unref();
  } catch {
    // Same: the user opens the URL themselves.
  }
};

const sleep = async (seconds: number): Promise<void> => {
  await delay(seconds * 1000);
};

interface Poll {
  tokenEndpoint: string;
  clientId: string;
  code: DeviceCode;
  // Seconds between requests, and when the code expires (epoch ms).
  interval: number;
  deadline: number;
}

// Poll the token endpoint until the owner approves or denies (RFC 8628 §3.4, §3.5).
const pollForToken = async (poll: Poll): Promise<TokenResponse> => {
  if (Date.now() >= poll.deadline) {
    return fail("the code expired; run `brierbook login` again");
  }
  await sleep(poll.interval);
  const res = await postForm(poll.tokenEndpoint, {
    grant_type: DEVICE_CODE_GRANT,
    device_code: poll.code.device_code,
    client_id: poll.clientId,
  });
  const tokens = TokenResponse.safeParse(res.body);
  if (res.ok && tokens.success) {
    return tokens.data;
  }
  const err = OAuthError.safeParse(res.body);
  const kind = err.success ? err.data.error : "";
  if (kind === "authorization_pending") {
    return await pollForToken(poll);
  }
  if (kind === "slow_down") {
    return await pollForToken({ ...poll, interval: poll.interval + 5 });
  }
  if (kind === "access_denied") {
    return fail("the request was denied");
  }
  if (kind === "expired_token") {
    return fail("the code expired; run `brierbook login` again");
  }
  return fail(`sign-in failed: ${oauthErrorText(res.body, res.status)}`);
};

const login = async (rawUrl: string | undefined): Promise<void> => {
  if (!present(rawUrl) || !URL.canParse(rawUrl)) {
    return fail(
      "give the URL of your brierbook, e.g. brierbook login https://brierbook.example.workers.dev"
    );
  }
  const url = trimUrl(rawUrl);
  const { resource, metadata } = await discover(url);
  if (metadata.device_authorization_endpoint === undefined) {
    return fail("this server does not support device sign-in");
  }
  const saved = readSavedConfig();
  const clientId =
    saved.url !== undefined &&
    trimUrl(saved.url) === url &&
    present(saved.clientId)
      ? saved.clientId
      : await registerClient(metadata, resource);
  const started = await postForm(metadata.device_authorization_endpoint, {
    client_id: clientId,
    scope: CLI_SCOPES.join(" "),
    resource,
  });
  const code = DeviceCode.safeParse(started.body);
  if (!started.ok || !code.success) {
    return fail(
      `could not start sign-in: ${oauthErrorText(started.body, started.status)}`
    );
  }
  const link =
    code.data.verification_uri_complete ?? code.data.verification_uri;
  process.stderr.write(
    `Open ${code.data.verification_uri} and enter the code ${code.data.user_code}\n(opening ${link})\nWaiting for approval...\n`
  );
  openBrowser(link);
  const tokens = await pollForToken({
    tokenEndpoint: metadata.token_endpoint,
    clientId,
    code: code.data,
    interval: code.data.interval ?? 5,
    deadline: Date.now() + code.data.expires_in * 1000,
  });
  saveConfig(toSaved(url, clientId, tokens));
  process.stderr.write(`Signed in to ${url}. Saved ${configFile()}\n`);
};

const logout = (): void => {
  rmSync(configFile(), { force: true });
  process.stderr.write(`Removed ${configFile()}\n`);
};

// Trade the refresh token for a new access token and save both.
const refresh = async (cfg: Config): Promise<Config> => {
  const saved = cfg.login;
  if (
    saved === null ||
    !present(saved.refreshToken) ||
    !present(saved.clientId)
  ) {
    return fail(`signed out of ${cfg.url}: run \`brierbook login ${cfg.url}\``);
  }
  const { resource, metadata } = await discover(cfg.url);
  const res = await postForm(metadata.token_endpoint, {
    grant_type: "refresh_token",
    refresh_token: saved.refreshToken,
    client_id: saved.clientId,
    resource,
  });
  const tokens = TokenResponse.safeParse(res.body);
  if (!res.ok || !tokens.success) {
    return fail(
      `session expired (${oauthErrorText(res.body, res.status)}): run \`brierbook login ${cfg.url}\``
    );
  }
  const next = toSaved(cfg.url, saved.clientId, tokens.data, saved);
  saveConfig(next);
  return { url: cfg.url, token: tokens.data.access_token, login: next };
};

// Refresh a minute before the access token expires.
const EXPIRY_MARGIN_MS = 60_000;

const fresh = async (cfg: Config): Promise<Config> => {
  const expiresAt = cfg.login?.expiresAt;
  return expiresAt !== undefined && expiresAt - EXPIRY_MARGIN_MS < Date.now()
    ? await refresh(cfg)
    : cfg;
};

const send = async (
  cfg: Config,
  method: string,
  route: string,
  body?: unknown
): Promise<Response> => {
  const headers = new Headers({ authorization: `Bearer ${cfg.token}` });
  if (body !== undefined) {
    headers.set("content-type", "application/json");
  }
  return await fetch(cfg.url + route, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
};

// Sends with a fresh token; on a 401 refreshes once and retries.
const authorizedFetch = async (
  cfg: Config,
  method: string,
  route: string,
  body?: unknown
): Promise<Response> => {
  const current = await fresh(cfg);
  const res = await send(current, method, route, body);
  if (res.status !== 401 || current.login === null) {
    return res;
  }
  return await send(await refresh(current), method, route, body);
};

// The parsed reply, and the JSON as the server sent it (for --json).
interface Reply<T> {
  value: T;
  raw: Json;
}

const api = async <S extends z.ZodType>(
  cfg: Config,
  schema: S,
  method: string,
  route: string,
  body?: unknown
): Promise<Reply<z.output<S>>> => {
  const res = await authorizedFetch(cfg, method, route, body);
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
  if (cmd === "login") {
    await login(args[0]);
    return;
  }
  if (cmd === "logout") {
    logout();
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
