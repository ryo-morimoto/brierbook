import { defineEnv, string } from "void/env";

// Static bearer tokens for CI and tests. People and agents sign in with Better Auth instead
// (passkey for the web, OAuth for MCP clients and the CLI), so both are optional.
export default defineEnv({
  // Acts as the human: may write forecasts and delete questions.
  BRIERBOOK_TOKEN: string().optional(),
  // Acts as an agent: everything except writing a forecast or deleting a question.
  BRIERBOOK_AGENT_TOKEN: string().optional(),
});
