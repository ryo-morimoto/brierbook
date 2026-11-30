#!/usr/bin/env bash
# Smoke test against a running dev server (npx vp dev --port 5199). Exits non-zero on the first failure.
set -u
B=${BRIERBOOK_URL:-http://localhost:5199}
H='Authorization: Bearer dev-human'; A='Authorization: Bearer dev-agent'; J='Content-Type: application/json'
fail=0
expect() { # name expected_status actual_status
  if [ "$2" = "$3" ]; then echo "ok   $1 ($3)"; else echo "FAIL $1 (want $2, got $3)"; fail=1; fi
}
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
expect "no auth" 401 "$(code $B/api/questions)"
ID=$(curl -s -H "$A" -H "$J" -d '{"title":"smoke: will this pass?","resolveBy":"2030-01-01","tags":["smoke"]}' $B/api/questions | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
expect "agent create returns id" yes "$([ "$ID" -gt 0 ] 2>/dev/null && echo yes || echo no)"
expect "bad input" 400 "$(code -H "$A" -H "$J" -d '{"title":"a\nb","resolveBy":"x"}' $B/api/questions)"
expect "agent forecast forbidden" 403 "$(code -X PUT -H "$A" -H "$J" -d '{"forecast":0.5}' $B/api/questions/$ID/forecast)"
expect "human forecast" 200 "$(code -X PUT -H "$H" -H "$J" -d '{"forecast":"60%"}' $B/api/questions/$ID/forecast)"
expect "patch" 200 "$(code -X PATCH -H "$A" -H "$J" -d '{"context":"more"}' $B/api/questions/$ID)"
expect "list status" 200 "$(code -H "$A" "$B/api/questions?status=open")"
expect "bad status" 400 "$(code -H "$A" "$B/api/questions?status=nope")"
expect "resolve" 200 "$(code -H "$A" -H "$J" -d '{"outcome":"yes","note":"smoke"}' $B/api/questions/$ID/resolve)"
expect "calibration" 200 "$(code -H "$H" $B/api/calibration)"
expect "schema" 200 "$(code -H "$A" $B/api/schema.json)"
expect "human token list by tag" 200 "$(code -H "$H" "$B/api/questions?tag=smoke")"
expect "bad bearer token" 401 "$(code -H "Authorization: Bearer nope" $B/api/questions)"
expect "page redirects to sign-in" 302 "$(code $B/)"
expect "agent delete forbidden" 403 "$(code -X DELETE -H "$A" $B/api/questions/$ID)"
expect "human delete" 204 "$(code -X DELETE -H "$H" $B/api/questions/$ID)"
expect "missing" 404 "$(code -H "$H" $B/api/questions/$ID)"
# MCP
M='Accept: application/json, text/event-stream'
mcp() { curl -s -H "$A" -H "$M" -H "$J" -d "$1" $B/mcp; }
TOOLS=$(mcp '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.tools.map(t=>t.name).sort().join(",")')
expect "mcp tools (no forecast or delete tool)" "calibration,create_question,due_questions,get_question,list_questions,resolve_question,update_question" "$TOOLS"
MID=$(mcp '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"create_question","arguments":{"title":"smoke mcp","resolveBy":"2030-01-01","tags":["smoke"]}}}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.structuredContent.id')
expect "mcp create" yes "$([ "$MID" -gt 0 ] 2>/dev/null && echo yes || echo no)"
ERR=$(mcp '{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"create_question","arguments":{"title":"x","resolveBy":"nope"}}}' | node -pe 'JSON.parse(require("fs").readFileSync(0)).result.isError')
expect "mcp invalid input is a tool error" true "$ERR"
expect "mcp no auth" 401 "$(code -H "$M" -H "$J" -d '{}' $B/mcp)"
curl -s -o /dev/null -X DELETE -H "$H" $B/api/questions/$MID
# CLI
npm run -s build:cli >/dev/null 2>&1 || { echo "FAIL build:cli"; fail=1; }
export BRIERBOOK_URL=$B BRIERBOOK_TOKEN=dev-human
C=cli/dist/brierbook.mjs
CID=$(node $C new "smoke cli question" --by 2030-01-02 --tag smoke --json | node -pe 'JSON.parse(require("fs").readFileSync(0)).id')
expect "cli new" yes "$([ "$CID" -gt 0 ] 2>/dev/null && echo yes || echo no)"
node $C p $CID 70% >/dev/null; expect "cli p" 0 $?
node $C ls --tag smoke >/dev/null; expect "cli ls" 0 $?
node $C show $CID >/dev/null; expect "cli show" 0 $?
node $C edit $CID --by 2030-01-03 >/dev/null; expect "cli edit" 0 $?
node $C resolve $CID no --note smoke >/dev/null; expect "cli resolve" 0 $?
node $C cal >/dev/null; expect "cli cal" 0 $?
node $C due >/dev/null; expect "cli due" 0 $?
BRIERBOOK_TOKEN=dev-agent node $C p $CID 0.5 >/dev/null 2>&1; expect "cli agent p forbidden" 2 $?
node $C show 99999 >/dev/null 2>&1; expect "cli missing" 3 $?
node $C rm $CID >/dev/null; expect "cli rm" 0 $?
exit $fail
