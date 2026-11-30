import { defineHandler } from "void";

import { body, guard, idParam } from "../../../../src/server/http";
import { resolveQuestion } from "../../../../src/server/store";

// Body: { "outcome": "yes" | "no" | "annulled" | null, "note": "evidence" }. null reopens.
export const POST = defineHandler(async (c) =>
  guard(c, async () => {
    const id = idParam(c);
    if (!id) {
      return null;
    }
    const b = await body(c);
    return resolveQuestion(
      id,
      (b.outcome ?? null) as never,
      typeof b.note === "string" ? b.note : ""
    );
  })
);
