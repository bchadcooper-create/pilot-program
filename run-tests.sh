#!/bin/bash
# Runs every test and FAILS if any of them does.
#
# Added Dec 1 2026 after shipping a regression: the deploy command piped each
# test through `tail -1`, so the pipeline's exit code was tail's, not the
# test's. "240 passed, 1 failed" scrolled past inside a chain that kept going
# and deployed anyway. Pipe nothing here; let each exit code stand.
set -u
fail=0
for f in tests/*.test.js tests/*.test.mjs; do
  [ -e "$f" ] || continue
  if out=$(node "$f" 2>&1); then
    printf '  ok   %-38s %s\n' "$(basename "$f")" "$(echo "$out" | tail -1)"
  else
    printf '  FAIL %-38s %s\n' "$(basename "$f")" "$(echo "$out" | tail -1)"
    echo "$out" | grep -E '✗|FAIL' | sed 's/^/       /'
    fail=1
  fi
done
node --check app.js || fail=1
[ $fail -eq 0 ] && echo "all green" || echo "SOMETHING FAILED - do not deploy"
exit $fail
