#!/usr/bin/env bash
# Run the test suites.
#   tools/test.sh          unit tests (Node >= 20, no extra dependencies)
#   tools/test.sh --ui     unit + UI checks (needs Python Playwright + Chromium, see tests/ui/run_ui.py)
#   tools/test.sh --ui --shots   also save screenshots to tests/ui/.out/
set -euo pipefail
cd "$(dirname "$0")/.."

echo "== unit"
node --test --test-concurrency=1 tests/unit/*.test.js

if [ "${1:-}" = "--ui" ]; then
  shift
  echo "== ui"
  node tests/ui/build-pages.js
  python3 tests/ui/run_ui.py "$@"
fi
