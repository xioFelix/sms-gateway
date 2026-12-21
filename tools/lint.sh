#!/usr/bin/env bash
# Static checks for this project. Runs locally and in CI; exits non-zero if anything fails.
# Categories with no matching files are skipped.
#   tools/lint.sh
set -uo pipefail
cd "$(dirname "$0")/.." || exit 1
GIT="git -c core.quotepath=false"   # print non-ASCII file names as-is

fail=0
step() { printf '\n== %s\n' "$1"; }
bad()  { echo "  ✗ $*"; fail=1; }
files() { $GIT ls-files "$@"; }

# Read one path per line on both macOS Bash 3.2 and Linux.
SCRIPTABLE=(); PLAINJS=(); DEVICESH=(); TOOLSH=(); PY=()
while IFS= read -r f; do
  case "$f" in
    *scriptable*/*.js) SCRIPTABLE+=("$f") ;;
    *.js|*.cjs) PLAINJS+=("$f") ;;
    android/service.d/*.sh) DEVICESH+=("$f") ;;
    tools/*.sh|tools/hooks/*|tests/*.sh) TOOLSH+=("$f") ;;
    *.py) PY+=("$f") ;;
  esac
done < <(files)

if [ ${#PLAINJS[@]} -gt 0 ]; then
  step "JavaScript syntax (Surge scripts, tests)"
  for f in "${PLAINJS[@]}"; do node --check "$f" 2>/dev/null || { bad "$f"; node --check "$f" 2>&1 | head -5; }; done
fi

if [ ${#SCRIPTABLE[@]} -gt 0 ]; then
  step "JavaScript syntax (Scriptable: top-level await allowed)"
  for f in "${SCRIPTABLE[@]}"; do
    node -e 'new (Object.getPrototypeOf(async function(){}).constructor)(require("fs").readFileSync(process.argv[1],"utf8"))' "$f" 2>/dev/null || bad "$f"
  done
fi

step "Shell syntax"
for f in "${DEVICESH[@]}"; do sh -n "$f" || bad "$f"; done
for f in "${TOOLSH[@]}"; do bash -n "$f" || bad "$f"; done
# Magisk uses both BusyBox ash and Android sh.
while IFS= read -r f; do sh -n "$f" || bad "$f"; done < <(
  files 'android/magisk/*.sh' 'android/magisk/*/ctl' 'android/magisk/*/update-binary'
)

step "ShellCheck"
if command -v shellcheck >/dev/null; then
  # device scripts run under Android's sh: check as POSIX sh; 'local' (SC3043) is supported there
  if [ ${#DEVICESH[@]} -gt 0 ]; then shellcheck -S warning -s sh -e SC3043 "${DEVICESH[@]}" || fail=1; fi
  shellcheck -x -S warning "${TOOLSH[@]}" || fail=1
else
  echo "  (shellcheck not installed — skipped; CI runs it)"
fi

if [ ${#PY[@]} -gt 0 ]; then
  step "Python syntax"
  for f in "${PY[@]}"; do python3 -m py_compile "$f" || bad "$f"; done
fi

step "Line endings (LF only — Android sh breaks on CRLF)"
crlf=$($GIT ls-files --eol | awk '$2 ~ /crlf/ {print $NF}')
if [ -z "$crlf" ]; then echo "  ok"; else bad "CRLF in: $crlf"; fi

step "Docs (every .md has a .zh-CN.md pair; relative links resolve)"
python3 - <<'PY' || fail=1
import pathlib, re, subprocess, sys
files = subprocess.run(["git", "-c", "core.quotepath=false", "ls-files", "*.md"], capture_output=True, text=True).stdout.split()
bad = []
for f in files:
    p = pathlib.Path(f)
    if not p.name.endswith(".zh-CN.md") and not p.with_name(p.stem + ".zh-CN.md").exists(): bad.append(f"missing Chinese pair for {f}")
    if p.name.endswith(".zh-CN.md") and not p.with_name(p.name.replace(".zh-CN.md", ".md")).exists(): bad.append(f"missing English pair for {f}")
    text = p.read_text(encoding="utf-8")
    links = re.findall(r"\]\(([^)#\s]+)(?:#[^)]*)?\)", text) + re.findall(r'(?:src|srcset)="([^"#\s]+)"', text)
    for link in links:
        if re.match(r"[a-z]+:", link) or link.startswith("../../"): continue
        if not (p.parent / link).exists(): bad.append(f"{f}: broken link {link}")
for b in bad: print("  ✗", b)
print("  ok" if not bad else "")
sys.exit(1 if bad else 0)
PY

step "Secrets"
if tools/check-secrets.sh --all; then echo "  ok"; else fail=1; fi

echo
if [ $fail = 0 ]; then echo "lint: all checks passed"; else echo "lint: FAILED"; fi
exit $fail
