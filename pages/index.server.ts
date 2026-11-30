import { defineHandler } from "void";
import type { InferProps } from "void";

import { ForecastInput, IdInput } from "../src/core/schema";
import { listQuestions, setForecast } from "../src/server/store";

export type Props = InferProps<typeof loader>;

export const loader = defineHandler(async () => {
  const [awaiting, open, due] = await Promise.all([
    listQuestions({ status: "awaiting_forecast", limit: 50 }),
    listQuestions({ status: "open", limit: 50 }),
    listQuestions({ status: "due", limit: 500 }),
  ]);
  return { awaiting, open, dueCount: due.length };
});

// The browser is the human (Basic auth), so it may write a forecast.
export const actions = {
  forecast: defineHandler.withValidator({
    body: ForecastInput.extend(IdInput.shape),
  })(async (_c, { body }) => {
    await setForecast(body.id, body.forecast);
  }),
};
