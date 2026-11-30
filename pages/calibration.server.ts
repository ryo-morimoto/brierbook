import { defineHandler } from "void";
import type { InferProps } from "void";

import { calibrationReport } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => ({
  report: await calibrationReport(c.req.query("tag")),
  tag: c.req.query("tag") ?? null,
}));
