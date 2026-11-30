---
name: brierbook
description: Ask the user for their forecast before giving a recommendation, using the brierbook MCP tools. Use when the user is about to make a decision whose outcome can be checked later (will this PR need rework, will this approach be accepted, will this finish by Friday, will users complain), or when they ask for your recommendation on such a choice.
---

# Forecast before the recommendation

brierbook is the user's prediction log. Its purpose is to train the user's judgment: they write a probability before they see your recommendation, and later the outcome is checked against it.

## When to create a question

Create one when all of these hold:

- A decision is about to be made, and you are about to recommend something.
- Its outcome can be checked by a known date (a PR merges or not, a test passes, a reviewer accepts, a number crosses a line).
- The user would learn something from being right or wrong.

Do not create one for every step. One question per real decision. Skip it when the user is in a hurry or says not to.

## How

1. Call `create_question` before you write your recommendation.
   - `title`: one line, yes/no, about the outcome only. Never put your recommendation in it. Good: "Will PR #42 merge without a rework commit by 2026-12-20?" Bad: "Should we use approach B (recommended)?"
   - `context`: the situation, the options, what work it is tied to, how the outcome will be judged. Write it so the user can forecast from it alone.
   - `links`: the issue, PR or doc.
   - `tags`: `reading:<principle>` for the principle your recommendation will rely on, plus `repo:<name>` when useful.
   - `resolveBy`: the first date the outcome can be checked.
2. Stop. Tell the user the question id and ask for their probability that the answer is yes. They write it themselves: `brierbook p <id> 70%`, the web app, or by telling you a number. You cannot write it.
3. After they answer (or explicitly skip), give your recommendation. If they told you a number in chat, remind them to record it with `brierbook p <id> <number>` if they have not.

If the user wants to change the question, use `update_question` before they forecast. After they have forecast, do not change its meaning; create a new question instead.

## Resolving

When questions are due (the session-start note mentions them, or you call `due_questions`), resolve them with the `resolve-due` skill when it fits the conversation. Never interrupt the user's task for it.
