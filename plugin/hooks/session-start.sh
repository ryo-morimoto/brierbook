#!/usr/bin/env bash
# Tell the agent, in one line, how many questions are due or waiting for a forecast.
# Quiet when there is nothing, when brierbook is not configured, or when the server is unreachable.
url="${BRIERBOOK_URL:-}"
token="${BRIERBOOK_AGENT_TOKEN:-}"
[ -n "$url" ] && [ -n "$token" ] || exit 0
count() {
  curl -fsS --max-time 3 -H "Authorization: Bearer $token" "$url/api/questions?status=$1&limit=500" 2>/dev/null |
    grep -o '"id":' | wc -l | tr -d ' '
}
due=$(count due) || exit 0
waiting=$(count awaiting_forecast) || exit 0
[ "${due:-0}" -gt 0 ] || [ "${waiting:-0}" -gt 0 ] || exit 0
echo "brierbook: ${due} question(s) due to resolve, ${waiting} waiting for the user's forecast. When it fits the conversation, resolve due ones with evidence (due_questions, resolve_question); do not interrupt the user's task for this."
