import { defineMiddleware } from "void";

import { roleOf } from "../src/server/auth";

export default defineMiddleware(async (c, next) => {
  if (roleOf(c)) {
    return next();
  }
  const api = c.req.path.startsWith("/api/") || c.req.path === "/mcp";
  return c.json(
    { error: "unauthorized" },
    401,
    api ? {} : { "WWW-Authenticate": 'Basic realm="brierbook"' }
  );
});
