import type { CloudContext } from "void";
import type { z } from "zod";

import type { ApiError, Question } from "../core/schema";
import { roleOf } from "./auth";

export const idParam = (c: CloudContext): number | null => {
  const n = Number(c.req.param("id"));
  return Number.isInteger(n) && n > 0 ? n : null;
};

// A body that is missing, not JSON or not an object is read as {}.
export const parseBody = async <S extends z.ZodType>(
  c: CloudContext,
  schema: S
): Promise<z.ZodSafeParseResult<z.output<S>>> => {
  try {
    const raw = await c.req.json<unknown>();
    return schema.safeParse(typeof raw === "object" && raw !== null ? raw : {});
  } catch {
    return schema.safeParse({});
  }
};

// 400 with the first message for each field.
export const invalid = (c: CloudContext, error: z.ZodError): Response => {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    const [key = "body"] = issue.path;
    fields[String(key)] ??= issue.message;
  }
  const out: ApiError = { error: "invalid input", fields };
  return c.json(out, 400);
};

export const notFound = (c: CloudContext): Response =>
  c.json({ error: "not found" }, 404);

export const forbiddenUnlessHuman = (c: CloudContext): Response | null =>
  roleOf(c) === "human"
    ? null
    : c.json(
        { error: "only the human writes forecasts and deletes questions" },
        403
      );

// null becomes 404, anything else is sent as JSON with status 200.
export const jsonOr404 = (c: CloudContext, value: Question | null): Response =>
  value === null ? notFound(c) : c.json(value);
