import { defineHandler } from "void";

import { roleOf } from "../src/server/auth";
import { handleMcp } from "../src/server/mcp";

// Streamable HTTP MCP endpoint at /mcp. The auth middleware has already checked the token.
const handler = defineHandler(
  async (c) => await handleMcp(c.req.raw, roleOf(c) ?? "agent")
);

export const POST = handler;
export const GET = handler;
export const DELETE = handler;
