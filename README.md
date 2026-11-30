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
| Claude Code plugin | skills + a quiet session-start note | `plugin/` |

All shapes come from one place: the zod schemas in [`src/core/schema.ts`](src/core/schema.ts). Routes validate with them, the CLI parses responses with them, MCP tools take their input schemas from them, and `/api/schema.json` publishes them as JSON Schema.

## Set up

brierbook runs on Cloudflare Workers with D1, built with [Void](https://void.cloud).

```sh
npm install
# three secrets: your token, the agents' token, the web password
npx void secret put BRIERBOOK_TOKEN
npx void secret put BRIERBOOK_AGENT_TOKEN
npx void secret put BASIC_AUTH_PASSWORD
npm run deploy            # void deploy: builds, creates D1, applies migrations
```

| Token | Can |
| --- | --- |
| `BRIERBOOK_TOKEN` | everything (your CLI) |
| `BRIERBOOK_AGENT_TOKEN` | everything except writing a forecast or deleting a question |
| `BASIC_AUTH_PASSWORD` | the web app (you; any user name) |

### CLI

```sh
npm run build:cli
export BRIERBOOK_URL=https://<your-worker>  BRIERBOOK_TOKEN=<your token>
node cli/dist/brierbook.mjs --help
```

Or write `~/.config/brierbook/config.json` with `{"url": "...", "token": "..."}`.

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
export BRIERBOOK_URL=https://<your-worker>  BRIERBOOK_AGENT_TOKEN=<agent token>
claude plugin marketplace add ryo-morimoto/brierbook
claude plugin install brierbook@brierbook
```

The plugin adds the MCP server, a `brierbook` skill (when and how to ask), a `resolve-due` skill (resolve with evidence; run it with `/loop` or `/schedule`), and a session-start hook that adds one line to the agent's context when questions are due or waiting. The hook stays silent otherwise.

Any other MCP client: point it at `$BRIERBOOK_URL/mcp` with `Authorization: Bearer <agent token>`.

### Phone

Open the web app and add it to the home screen. The home screen lists questions waiting for your forecast with one-tap 10–90% buttons. "N to resolve" stays a quiet link at the bottom.

## Develop

```sh
printf 'BRIERBOOK_TOKEN=dev-human\nBRIERBOOK_AGENT_TOKEN=dev-agent\nBASIC_AUTH_PASSWORD=dev\n' > .env
npx void db migrate
npx vp dev --port 5199
npm run check            # Ultracite (oxlint + oxfmt) with @cloudflare/oxlint-config
npm test                 # unit tests (src/core)
./scripts/smoke.sh       # REST, MCP and CLI against the dev server
```

## License

MIT
