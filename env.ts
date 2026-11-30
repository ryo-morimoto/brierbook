import { defineEnv, string } from "void/env";

export default defineEnv({
  // Full access: the human's CLI.
  BRIERBOOK_TOKEN: string(),
  // Everything except writing a forecast: agents (CLI and MCP).
  BRIERBOOK_AGENT_TOKEN: string(),
  // Browser and PWA (user name is ignored).
  BASIC_AUTH_PASSWORD: string(),
});
