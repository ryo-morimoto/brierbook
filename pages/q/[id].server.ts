import { defineHandler } from "void";
import type { InferProps } from "void";

import {
  ForecastInput,
  IdInput,
  QuestionForm,
  ResolveInput,
} from "../../src/core/schema";
import { requireOwner } from "../../src/server/owner";
import {
  getQuestion,
  resolveQuestion,
  setForecast,
  updateQuestion,
} from "../../src/server/store";

export type Props = InferProps<typeof loader>;

const idOf = (params: Record<string, string>): number =>
  IdInput.parse(params).id;

export const loader = defineHandler(async (c) => {
  requireOwner(c);
  const q = await getQuestion(idOf(c.req.param()));
  if (q === null) {
    return c.notFound();
  }
  return { q };
});

export const actions = {
  forecast: defineHandler.withValidator({ body: ForecastInput })(
    async (c, { body }) => {
      requireOwner(c);
      await setForecast(idOf(c.req.param()), body.forecast);
    }
  ),
  resolve: defineHandler.withValidator({ body: ResolveInput })(
    async (c, { body }) => {
      requireOwner(c);
      await resolveQuestion(idOf(c.req.param()), body.outcome, body.note);
    }
  ),
  update: defineHandler.withValidator({ body: QuestionForm })(
    async (c, { body }) => {
      requireOwner(c);
      await updateQuestion(idOf(c.req.param()), body);
    }
  ),
};
