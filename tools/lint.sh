#!/usr/bin/env bash
# Static checks. Runs locally and in CI; exits non-zero on the first category that fails.
#   tools/lint.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
GIT="git -c core.quotepath=false"   # print Chinese file names as-is

fail=0
step() { printf '\n== %s\n' "$1"; }
bad()  { echo "  ✗ $*"; fail=1; }

step "JavaScript syntax (Surge scripts, tests: plain scripts)"
while IFS= read -r f; do node --check "$f" 2>/dev/null || { bad "$f"; node --check "$f" 2>&1 | head -5; }; done \
  < <($GIT ls-files 'surge/*.js' 'tests/*.js')

step "JavaScript syntax (Scriptable scripts: top-level await allowed)"
while IFS= read -r f; do
  node -e 'new (Object.getPrototypeOf(async function(){}).constructor)(require("fs").readFileSync(process.argv[1],"utf8"))' "$f" 2>/dev/null \
    || bad "$f"
done < <($GIT ls-files 'scriptable/*.js' 'scriptable-standalone/*.js')

step "Shell syntax"
for f in $($GIT ls-files 'android/*.sh'); do sh -n "$f" || bad "$f"; done
for f in $($GIT ls-files 'tools/*.sh') tools/hooks/pre-commit; do bash -n "$f" || bad "$f"; done

step "ShellCheck"
if command -v shellcheck >/dev/null; then
  # android/*.sh run under Android's mksh/toybox sh: check as POSIX sh; SC3043 'local' is supported there
  mapfile -t A < <($GIT ls-files 'android/*.sh'); mapfile -t T < <($GIT ls-files 'tools/*.sh')
  shellcheck -S warning -s sh -e SC3043 "${A[@]}" || fail=1
  shellcheck -S warning "${T[@]}" tools/hooks/pre-commit || fail=1
else
  echo "  (shellcheck not installed — skipped; CI runs it)"
fi

step "Python syntax"
for f in $($GIT ls-files '*.py'); do python3 -m py_compile "$f" || bad "$f"; done

step "Line endings (LF only — Android sh breaks on CRLF)"
crlf=$($GIT ls-files --eol | awk '$2 ~ /crlf/ {print $NF}')
[ -z "$crlf" ] && echo "  ok" || bad "CRLF in: $crlf"

step "Docs (every .md has a .zh-CN.md pair; relative links resolve)"
python3 - <<'PY' || fail=1
import pathlib, re, subprocess, sys
files = subprocess.run(["git", "-c", "core.quotepath=false", "ls-files", "*.md"], capture_output=True, text=True).stdout.split()
bad = []
for f in files:
    p = pathlib.Path(f)
    if not p.name.endswith(".zh-CN.md") and not p.with_name(p.stem + ".zh-CN.md").exists(): bad.append(f"missing Chinese pair for {f}")
    if p.name.endswith(".zh-CN.md") and not p.with_name(p.name.replace(".zh-CN.md", ".md")).exists(): bad.append(f"missing English pair for {f}")
    for link in re.findall(r"\]\(([^)#\s]+)(?:#[^)]*)?\)", p.read_text(encoding="utf-8")):
        if re.match(r"[a-z]+:", link) or link.startswith("../../"): continue
        if not (p.parent / link).exists(): bad.append(f"{f}: broken link {link}")
for b in bad: print("  ✗", b)
print("  ok" if not bad else "", end="")
sys.exit(1 if bad else 0)
PY
echo

step "Secrets"
tools/check-secrets.sh --all && echo "  ok" || fail=1

echo
[ $fail = 0 ] && echo "lint: all checks passed" || echo "lint: FAILED"
exit $fail
