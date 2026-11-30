import { defineHandler } from "void";

import { parseForecast } from "../../../../src/core/question";
import {
  body,
  forbiddenUnlessHuman,
  guard,
  idParam,
} from "../../../../src/server/http";
import { setForecast } from "../../../../src/server/store";

// Only the human writes a forecast. Body: { "forecast": 0.7 } (also accepts "70%").
export const PUT = defineHandler(async (c) =>
  guard(c, async () => {
    const denied = forbiddenUnlessHuman(c);
    if (denied) {
      return denied;
    }
    const id = idParam(c);
    if (!id) {
      return null;
    }
    const raw = (await body(c)).forecast;
    const p = typeof raw === "string" ? parseForecast(raw) : raw;
    return setForecast(id, p as number);
  })
);
