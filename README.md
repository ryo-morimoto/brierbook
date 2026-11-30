# brierbook

An agent-native prediction log. Your agent asks a question about the outcome **before** it gives a recommendation, you write your probability, and later the agent resolves the question with evidence. Over time you see your calibration.

Why: reading an AI recommendation first anchors your judgment, and judgment you never score does not improve. brierbook makes "forecast first, check later" cheap enough to do every day.

- **Questions are tied to your work**: the agent writes the title (outcome only, never its recommendation), the context, links to the issue or PR, and a `reading:<principle>` tag.
- **Only you write the forecast**: agents can create, edit and resolve questions, but no agent token or MCP tool can write a probability.
- **Resolution runs on a schedule**: the agent checks due questions against the evidence (PR state, CI, the issue) and resolves them with a note, or asks you when unclear.
- **Calibration**: Brier score against always answering the base rate, calibration bins and the biggest misses. Under 100 scored questions it tells you to read the misses instead of trusting the numbers.

## Interfaces

| Interface | For | Where |
| --- | --- | --- |
| MCP (Streamable HTTP) | agents | `/mcp` |
| CLI | you and agents, pipes (`--json`) | `cli/` (`brierbook`) |
| Web / PWA | you, on the phone | `/` |
| REST + JSON Schema | anything | `/api/*`, `/api/schema.json` |
| Claude Code plugin | skills + the MCP server | `plugin/` |

All shapes come from one place: the zod schemas in [`src/core/schema.ts`](src/core/schema.ts). Routes validate with them, the CLI parses responses with them, MCP tools take their input schemas from them, and `/api/schema.json` publishes them as JSON Schema.

## Set up

brierbook runs on Cloudflare Workers with D1, built with [Void](https://void.cloud). Sign-in is [Better Auth](https://www.better-auth.com): one owner with passkeys, and an OAuth 2.1 provider for MCP clients and the CLI.

```sh
npm install
npm run deploy            # void deploy: builds, creates D1, applies migrations
```

There are no secrets to set. `void deploy` creates Better Auth's `BETTER_AUTH_SECRET` on the first deploy and reuses it later.

Then open the deployed URL. On the first visit, `/sign-in` offers **Create your passkey**: whoever creates it becomes the owner, and after that the page only signs in (no one else can create an account). Add a passkey for each device under **account**.

| Who | Signs in with | Can |
| --- | --- | --- |
| You, in the browser | a passkey | everything |
| You, with the CLI | `brierbook login` (OAuth device flow, scope `forecast`) | everything |
| Agents through MCP | OAuth in the browser when the client connects (scope `questions`) | everything except writing a forecast or deleting a question |

Optional static tokens for CI and tests: `npx void secret put BRIERBOOK_TOKEN` (acts as you) and `npx void secret put BRIERBOOK_AGENT_TOKEN` (acts as an agent). Leave them unset otherwise.

After changing `auth.ts`, run `npx void db generate` and commit the migration: a direct Cloudflare deploy creates Better Auth's tables from it.

### CLI

```sh
npm run build:cli
node cli/dist/brierbook.mjs login https://<your-worker>
```

`login` prints a code and opens `/device` in your browser; approve it there. The token is saved in `~/.config/brierbook/config.json` (mode 0600) and refreshed automatically. `brierbook logout` removes it. `BRIERBOOK_URL` and `BRIERBOOK_TOKEN` (a static token) override the file.

```sh
brierbook ls --status awaiting_forecast
brierbook p 12 70%            # your forecast
brierbook show 12
brierbook edit 12             # opens $EDITOR
brierbook due                 # questions whose date has come
brierbook cal                 # calibration and the biggest misses
brierbook ls --json | jq ...  # every command has --json
```

### Claude Code plugin

```sh
claude plugin marketplace add ryo-morimoto/brierbook
claude plugin install brierbook@brierbook
```

The plugin asks only for your brierbook URL. Then run `/mcp` in Claude Code and sign in: the browser shows what the client asks for, and you allow it once. The MCP token can never write a forecast.

The plugin adds the MCP server, a `brierbook` skill (when and how to ask), and a `resolve-due` skill (resolve with evidence; run it with `/loop` or `/schedule`).

Any other MCP client: point it at `https://<your-worker>/mcp`. It discovers the authorization server from the 401 response (protected resource metadata) and registers itself (dynamic client registration).

### Phone

Open the web app, sign in with your passkey, and add it to the home screen. The home screen lists questions waiting for your forecast with one-tap 10–90% buttons. "N to resolve" stays a quiet link at the bottom.

## Develop

```sh
printf 'BRIERBOOK_TOKEN=dev-human\nBRIERBOOK_AGENT_TOKEN=dev-agent\n' > .env
npx void db migrate
npx vp dev --port 5199
npm run check            # Ultracite (oxlint + oxfmt) with @cloudflare/oxlint-config
npm test                 # unit tests (src/core)
./scripts/smoke.sh       # REST, MCP and CLI against the dev server (static tokens)
```

Locally, open http://localhost:5199 and create a passkey (Chrome's DevTools can add a virtual authenticator). `npx void db reset --yes` starts over with no owner.

## License

MIT
