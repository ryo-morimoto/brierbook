import { defineHandler } from "void";

import { ForecastInput } from "../../../../src/core/schema";
import {
  forbiddenUnlessHuman,
  idParam,
  invalid,
  jsonOr404,
  notFound,
  parseBody,
} from "../../../../src/server/http";
import { setForecast } from "../../../../src/server/store";

// Only the human writes a forecast. Body: { "forecast": 0.7 } (also accepts "70%").
export const PUT = defineHandler(async (c) => {
  const denied = forbiddenUnlessHuman(c);
  if (denied !== null) {
    return denied;
  }
  const id = idParam(c);
  if (id === null) {
    return notFound(c);
  }
  const input = await parseBody(c, ForecastInput);
  if (!input.success) {
    return invalid(c, input.error);
  }
  return jsonOr404(c, await setForecast(id, input.data.forecast));
});
