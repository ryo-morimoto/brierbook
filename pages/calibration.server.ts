import { defineHandler } from "void";
import type { InferProps } from "void";

import { requireOwner } from "../src/server/owner";
import { calibrationReport } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  requireOwner(c);
  return {
    report: await calibrationReport(c.req.query("tag")),
    tag: c.req.query("tag") ?? null,
  };
});
