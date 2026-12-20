#!/bin/bash
# Claude Code PreToolUse hook: before Claude runs `git push` in this repo, run the
# same checks CI runs (typecheck, lint, format, tests, build). If any fail, block
# the push (exit 2) and hand the error back to Claude so it fixes it first.
# Any other command passes straight through.

cmd=$(jq -r '.tool_input.command // ""')

# Only act on git push commands.
if ! printf '%s' "$cmd" | grep -Eq '(^|[^[:alnum:]_-])git[[:space:]].*push([[:space:]]|$)'; then
  exit 0
fi

cd "${CLAUDE_PROJECT_DIR:-.}/web" || exit 0

# Fresh worktrees have no node_modules yet.
if [ ! -d node_modules ]; then
  npm ci --silent >/dev/null 2>&1
fi

if ! out=$( { npm run check && npm run build; } 2>&1 ); then
  echo "Push blocked: 'npm run check' or 'npm run build' failed in web/. Fix it, then push again." >&2
  printf '%s\n' "$out" | tail -40 >&2
  exit 2
fi

exit 0
