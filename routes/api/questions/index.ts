import { defineHandler } from "void";

import type { Status } from "../../../src/core/question";
import { roleOf } from "../../../src/server/auth";
import { body, guard } from "../../../src/server/http";
import { createQuestion, listQuestions } from "../../../src/server/store";

const STATUSES = ["awaiting_forecast", "open", "due", "resolved"];

export const GET = defineHandler(async (c) =>
  guard(c, async () => {
    const status = c.req.query("status");
    if (status && !STATUSES.includes(status)) {
      return c.json(
        { error: `status must be one of ${STATUSES.join(", ")}` },
        400
      );
    }
    const limit = c.req.query("limit");
    return listQuestions({
      status: status as Status | undefined,
      tag: c.req.query("tag"),
      limit: limit ? Number(limit) : undefined,
    });
  })
);

export const POST = defineHandler(async (c) =>
  guard(c, async () => {
    const b = await body(c);
    const q = await createQuestion(b as never, roleOf(c) ?? "agent");
    return c.json(q, 201);
  })
);
