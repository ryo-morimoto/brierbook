// The MCP endpoint. Every tool's input comes from the schemas in src/core/schema.ts.
// There is deliberately no tool to write a forecast or delete a question: those are the human's.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

import {
  Calibration,
  ListQuery,
  NewQuestion,
  Question,
  QuestionPatch,
  ResolveInput,
  Status,
} from "../core/schema";
import type { Author } from "../core/schema";
import {
  calibrationReport,
  createQuestion,
  getQuestion,
  listQuestions,
  resolveQuestion,
  updateQuestion,
} from "./store";

const INSTRUCTIONS = `brierbook is the user's prediction log. Use it to make the user forecast before they see your recommendation.

When a decision is coming whose outcome can be checked later (will this PR need rework, will this approach be accepted, will this migration finish by Friday):
1. Call create_question BEFORE you write your recommendation. The title asks about the outcome only and never contains your recommendation. Put the situation, what work it is tied to and why it matters in context; put issue/PR URLs in links; tag the principle your recommendation will rely on as "reading:<name>".
2. Stop and ask the user for their probability. They write it themselves (CLI \`brierbook p <id> 70%\`, the web app, or by telling you; you cannot write it). Only then give your recommendation.
3. When the resolve date has come, call due_questions, check the evidence (PR state, CI, the issue, the user's reply) and call resolve_question with an outcome and a note naming the evidence. If the evidence is unclear, ask the user instead of guessing.

Keep it light: one question per real decision, not per step.`;

const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
});

const notFound = (id: number) => ({
  content: [{ type: "text" as const, text: `question ${id} not found` }],
  isError: true,
});

const Id = z.object({ id: z.number().int().positive() });

export const buildServer = (author: Author): McpServer => {
  const server = new McpServer(
    { name: "brierbook", version: "0.1.0" },
    { instructions: INSTRUCTIONS }
  );

  server.registerTool(
    "create_question",
    {
      title: "Create a question",
      description:
        "Ask a yes/no question about an outcome that can be checked later, tied to the current work. Call this before giving your recommendation, then stop and ask the user for their probability. The title must not contain your recommendation.",
      inputSchema: NewQuestion.omit({ createdBy: true }),
      outputSchema: Question,
    },
    async (input) => {
      const q = await createQuestion(input, author);
      return { ...text(q), structuredContent: q };
    }
  );

  server.registerTool(
    "list_questions",
    {
      title: "List questions",
      description: `List questions, newest first. Filter by status (${Status.options.join(", ")}) and tag.`,
      inputSchema: ListQuery,
      annotations: { readOnlyHint: true },
    },
    async (query) => text(await listQuestions(query))
  );

  server.registerTool(
    "get_question",
    {
      title: "Get a question",
      description: "Read one question with its context, forecast and outcome.",
      inputSchema: Id,
      outputSchema: Question,
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => {
      const q = await getQuestion(id);
      return q === null ? notFound(id) : { ...text(q), structuredContent: q };
    }
  );

  server.registerTool(
    "update_question",
    {
      title: "Edit a question",
      description:
        "Fix the title, context, links, tags or resolve date. Do not change the meaning of a question after the user has forecast it; create a new one instead.",
      inputSchema: QuestionPatch.extend(Id.shape),
      outputSchema: Question,
    },
    async ({ id, ...patch }) => {
      const q = await updateQuestion(id, patch);
      return q === null ? notFound(id) : { ...text(q), structuredContent: q };
    }
  );

  server.registerTool(
    "due_questions",
    {
      title: "Questions to resolve",
      description:
        "Questions whose resolve date has come and that have no outcome yet, oldest first. Check each one's evidence and resolve it, or ask the user.",
      inputSchema: z.object({}),
      annotations: { readOnlyHint: true },
    },
    async () => text(await listQuestions({ status: "due" }))
  );

  server.registerTool(
    "resolve_question",
    {
      title: "Resolve a question",
      description:
        'Record the outcome ("yes", "no", or "annulled" when the question stopped making sense; null reopens it). The note must name the evidence, e.g. a PR URL or what the user said.',
      inputSchema: ResolveInput.extend(Id.shape),
      outputSchema: Question,
    },
    async ({ id, outcome, note }) => {
      const q = await resolveQuestion(id, outcome, note);
      return q === null ? notFound(id) : { ...text(q), structuredContent: q };
    }
  );

  server.registerTool(
    "calibration",
    {
      title: "Calibration",
      description:
        "Brier score against always answering the base rate, calibration bins and the biggest misses. Under 100 scored questions, talk about the misses, not the numbers.",
      inputSchema: z.object({ tag: z.string().optional() }),
      outputSchema: Calibration,
      annotations: { readOnlyHint: true },
    },
    async ({ tag }) => {
      const report = await calibrationReport(tag);
      return { ...text(report), structuredContent: report };
    }
  );

  return server;
};

// Stateless: a new server and transport per request, JSON responses instead of SSE.
export const handleMcp = async (
  request: Request,
  author: Author
): Promise<Response> => {
  const server = buildServer(author);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return await transport.handleRequest(request);
};
