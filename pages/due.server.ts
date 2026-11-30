import { defineHandler } from "void";
import type { InferProps } from "void";

import { requireOwner } from "../src/server/owner";
import { listQuestions } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  requireOwner(c);
  return {
    due: await listQuestions({ status: "due", limit: 500 }),
  };
});
