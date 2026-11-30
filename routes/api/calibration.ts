import { defineHandler } from "void";

import { calibrationReport } from "../../src/server/store";

export const GET = defineHandler(async (c) =>
  c.json(await calibrationReport(c.req.query("tag")))
);
