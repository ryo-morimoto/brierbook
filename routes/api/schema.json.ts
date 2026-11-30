import { defineHandler } from "void";
import { z } from "zod";

import {
  ApiError,
  Calibration,
  ForecastInput,
  ListQuery,
  NewQuestion,
  Question,
  QuestionPatch,
  ResolveInput,
} from "../../src/core/schema";

// JSON Schema of what the API reads and returns, so agents can learn the shapes.
const input = { io: "input", unrepresentable: "any" } as const;
const output = { io: "output", unrepresentable: "any" } as const;

const document = {
  requests: {
    NewQuestion: z.toJSONSchema(NewQuestion, input),
    QuestionPatch: z.toJSONSchema(QuestionPatch, input),
    ForecastInput: z.toJSONSchema(ForecastInput, input),
    ResolveInput: z.toJSONSchema(ResolveInput, input),
    ListQuery: z.toJSONSchema(ListQuery, input),
  },
  responses: {
    Question: z.toJSONSchema(Question, output),
    Calibration: z.toJSONSchema(Calibration, output),
    ApiError: z.toJSONSchema(ApiError, output),
  },
};

export const GET = defineHandler((c) => c.json(document));
