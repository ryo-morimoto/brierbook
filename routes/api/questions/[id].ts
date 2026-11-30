import { defineHandler } from "void";

import { QuestionPatch } from "../../../src/core/schema";
import {
  forbiddenUnlessHuman,
  idParam,
  invalid,
  jsonOr404,
  notFound,
  parseBody,
} from "../../../src/server/http";
import {
  deleteQuestion,
  getQuestion,
  updateQuestion,
} from "../../../src/server/store";

export const GET = defineHandler(async (c) => {
  const id = idParam(c);
  return id === null ? notFound(c) : jsonOr404(c, await getQuestion(id));
});

// title, context, links, tags, resolveBy. Forecast and outcome have their own endpoints.
export const PATCH = defineHandler(async (c) => {
  const id = idParam(c);
  if (id === null) {
    return notFound(c);
  }
  const patch = await parseBody(c, QuestionPatch);
  if (!patch.success) {
    return invalid(c, patch.error);
  }
  return jsonOr404(c, await updateQuestion(id, patch.data));
});

export const DELETE = defineHandler(async (c) => {
  const denied = forbiddenUnlessHuman(c);
  if (denied !== null) {
    return denied;
  }
  const id = idParam(c);
  return id !== null && (await deleteQuestion(id))
    ? new Response(null, { status: 204 })
    : notFound(c);
});
