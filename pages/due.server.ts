import { defineHandler } from "void";
import type { InferProps } from "void";

import { listQuestions } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => ({
  due: await listQuestions({ status: "due", limit: 500 }),
}));
