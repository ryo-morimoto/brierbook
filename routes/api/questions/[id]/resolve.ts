import { defineHandler } from "void";

import { ResolveInput } from "../../../../src/core/schema";
import {
  idParam,
  invalid,
  jsonOr404,
  notFound,
  parseBody,
} from "../../../../src/server/http";
import { resolveQuestion } from "../../../../src/server/store";

// Body: { "outcome": "yes" | "no" | "annulled" | null, "note": "evidence" }. null reopens.
export const POST = defineHandler(async (c) => {
  const id = idParam(c);
  if (id === null) {
    return notFound(c);
  }
  const input = await parseBody(c, ResolveInput);
  if (!input.success) {
    return invalid(c, input.error);
  }
  const { outcome, note } = input.data;
  return jsonOr404(c, await resolveQuestion(id, outcome, note));
});
