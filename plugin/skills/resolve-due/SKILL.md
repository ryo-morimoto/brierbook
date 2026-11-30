---
name: resolve-due
description: Resolve brierbook questions whose resolve date has come, with evidence. Use when the user asks to resolve or review their predictions, when a session-start note says questions are due and the user has a moment, or on a schedule (/loop or /schedule).
---

# Resolve due questions

1. Call `due_questions`.
2. For each question, gather evidence from what its `links` and `context` point to: PR and issue state (`gh pr view`, `gh issue view`), CI results, release notes, the repository history.
3. Decide:
   - Clear evidence: call `resolve_question` with `yes` or `no` and a `note` that names the evidence (a URL, a commit, a date).
   - The question no longer makes sense (the plan changed, the work was cancelled): `annulled`, with the reason.
   - Unclear or only the user can know: do not guess. Ask the user in one short line per question, then resolve with their answer as the note.
   - Not yet decidable: update `resolveBy` with `update_question` to the next date it can be checked.
4. Report briefly: what you resolved, what you asked, and the biggest misses (forecast far from the outcome). Suggest `calibration` only when there are enough resolved questions to talk about.

Keep the user's forecast untouched. You never write or change a forecast.
