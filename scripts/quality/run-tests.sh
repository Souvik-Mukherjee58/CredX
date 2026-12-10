#!/usr/bin/env sh
# Runs a vitest project and prints only the summary and failures. Usage: scripts/quality/run-tests.sh <project> [extra args]
out="${TMPDIR:-/tmp}/credx-vitest-$1.txt"
node node_modules/vitest/vitest.mjs run --project "$@" > "$out" 2>&1
code=$?
grep -nE "FAIL|AssertionError|Error:|expected|Test Files|Tests  |Coverage|threshold|ERROR" "$out" | head -60
exit $code
