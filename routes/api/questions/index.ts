import { defineHandler } from "void";

import { ListQuery, NewQuestion } from "../../../src/core/schema";
import { roleOf } from "../../../src/server/auth";
import { invalid, parseBody } from "../../../src/server/http";
import { createQuestion, listQuestions } from "../../../src/server/store";

export const GET = defineHandler(async (c) => {
  const query = ListQuery.safeParse(c.req.query());
  if (!query.success) {
    const [first] = query.error.issues;
    return c.json({ error: first?.message ?? "invalid query" }, 400);
  }
  return c.json(await listQuestions(query.data));
});

export const POST = defineHandler(async (c) => {
  const input = await parseBody(c, NewQuestion);
  if (!input.success) {
    return invalid(c, input.error);
  }
  return c.json(await createQuestion(input.data, roleOf(c) ?? "agent"), 201);
});
