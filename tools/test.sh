#!/usr/bin/env bash
# Run this project's tests.
#   tools/test.sh               unit tests (Node tests in tests/unit, shell tests in tests/*.test.sh)
#   tools/test.sh --ui [--shots]  also the headless-Chromium UI checks in tests/ui (if the project has them)
set -euo pipefail
cd "$(dirname "$0")/.." || exit 1
shopt -s nullglob
ran=0

js=(tests/unit/*.test.js)
if [ ${#js[@]} -gt 0 ]; then echo "== unit (node)"; node --test --test-concurrency=1 "${js[@]}"; ran=1; fi

sh_tests=(tests/*.test.sh)
for t in "${sh_tests[@]}"; do echo "== $t"; bash "$t"; ran=1; done

if [ "${1:-}" = "--ui" ]; then
  shift
  if [ -f tests/ui/run_ui.py ]; then
    echo "== ui"; node tests/ui/build-pages.js; python3 tests/ui/run_ui.py "$@"; ran=1
  else
    echo "(no UI tests in this project)"
  fi
fi

[ $ran = 1 ] || echo "(no tests found)"
