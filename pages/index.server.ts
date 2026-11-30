import { defineHandler } from "void";
import type { InferProps } from "void";

import { ForecastInput, IdInput } from "../src/core/schema";
import { requireOwner } from "../src/server/owner";
import { listQuestions, setForecast } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async (c) => {
  requireOwner(c);
  const [awaiting, open, due] = await Promise.all([
    listQuestions({ status: "awaiting_forecast", limit: 50 }),
    listQuestions({ status: "open", limit: 50 }),
    listQuestions({ status: "due", limit: 500 }),
  ]);
  return { awaiting, open, dueCount: due.length };
});

// The browser is the signed-in owner (the auth middleware checked the session), so it may write a forecast.
export const actions = {
  forecast: defineHandler.withValidator({
    body: ForecastInput.extend(IdInput.shape),
  })(async (c, { body }) => {
    requireOwner(c);
    await setForecast(body.id, body.forecast);
  }),
};
