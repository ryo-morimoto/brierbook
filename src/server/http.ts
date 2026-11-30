import type { Context } from "hono";

import { roleOf } from "./auth";
import { InputError } from "./store";

export function idParam(c: Context): number | null {
  const n = Number(c.req.param("id"));
  return Number.isInteger(n) && n > 0 ? n : null;
}

export async function body(c: Context): Promise<Record<string, unknown>> {
  try {
    const b = await c.req.json();
    return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

export const notFound = (c: Context) => c.json({ error: "not found" }, 404);

export function forbiddenUnlessHuman(c: Context): Response | null {
  return roleOf(c) === "human"
    ? null
    : c.json(
        { error: "only the human writes forecasts and deletes questions" },
        403
      );
}

// Turn input errors into 400 with the field messages.
export async function guard(
  c: Context,
  f: () => Promise<Response | object | null>
): Promise<Response> {
  try {
    const r = await f();
    if (r instanceof Response) {
      return r;
    }
    return r === null ? notFound(c) : c.json(r);
  } catch (error) {
    if (error instanceof InputError) {
      return c.json({ error: "invalid input", fields: error.errors }, 400);
    }
    throw error;
  }
}
