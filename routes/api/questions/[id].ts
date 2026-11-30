import { defineHandler } from "void";

import {
  body,
  forbiddenUnlessHuman,
  guard,
  idParam,
  notFound,
} from "../../../src/server/http";
import {
  deleteQuestion,
  getQuestion,
  updateQuestion,
} from "../../../src/server/store";

export const GET = defineHandler(async (c) =>
  guard(c, async () => {
    const id = idParam(c);
    return id ? getQuestion(id) : null;
  })
);

// title, context, links, tags, resolveBy. Forecast and outcome have their own endpoints.
export const PATCH = defineHandler(async (c) =>
  guard(c, async () => {
    const id = idParam(c);
    if (!id) {
      return null;
    }
    const b = await body(c);
    const { title, context, links, tags, resolveBy } = b as Record<
      string,
      never
    >;
    return updateQuestion(id, { title, context, links, tags, resolveBy });
  })
);

export const DELETE = defineHandler(async (c) =>
  guard(c, async () => {
    const denied = forbiddenUnlessHuman(c);
    if (denied) {
      return denied;
    }
    const id = idParam(c);
    return id && (await deleteQuestion(id))
      ? new Response(null, { status: 204 })
      : notFound(c);
  })
);
