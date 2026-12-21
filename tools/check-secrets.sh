#!/usr/bin/env bash
# Secret scanner. Blocks commits that contain anything that looks like a credential.
#   tools/check-secrets.sh          scan the staged changes (run by the pre-commit hook)
#   tools/check-secrets.sh --all    scan every tracked file (run by lint / CI)
# For a genuine false positive, append the comment  secret-scan:ignore  to that line.
set -uo pipefail
# APK helpers and screenshots can contain invalid UTF-8. Scan every byte on macOS too.
export LC_ALL=C
cd "$(git rev-parse --show-toplevel)" || exit 1
GIT="git -c core.quotepath=false"   # otherwise non-ASCII file names come back escaped and get skipped

PATTERNS=(
  '[0-9A-Fa-f]{32}'                          # SM4 key (32 hex chars)
  'sk-[A-Za-z0-9]{20,}'                      # DeepSeek / OpenAI-style API key
  'tskey-[A-Za-z0-9-]{10,}'                  # Tailscale auth key
  'art_live_[A-Za-z0-9]{8,}'                 # AllRatesToday API key
  'api\.day\.app/[A-Za-z0-9]{10,}'           # Bark device key
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'       # private key
  '(password|passphrase|ca-passphrase)[[:space:]]*=[[:space:]]*[^[:space:],]{4,}'  # Surge MITM passphrase etc.
  '(^|[^0-9])1[3-9][0-9]{9}([^0-9]|$)'        # mainland China mobile number (digit boundaries so ms timestamps do not match)
  '(^|[^0-9.])100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\.[0-9]{1,3}\.[0-9]{1,3}'  # Tailscale / CGNAT address (100.64.0.0/10)  secret-scan:ignore
)

# Your own strings that must never be committed (your domain, real IPs, account names): one per line in
# .git/secret-patterns. That file lives inside .git, so it is never committed or pushed.
LOCAL_PATTERNS="$(git rev-parse --git-dir)/secret-patterns"
BLOCK_FILES='\.(p12|pfx|key|pem|mobileconfig)$|(^|/)\.env$'

if [ "${1:-}" = "--all" ]; then files=$($GIT ls-files); else files=$($GIT diff --cached --name-only --diff-filter=ACM); fi
[ -z "$files" ] && exit 0

bad=0
while IFS= read -r f; do
  [ -f "$f" ] || continue
  if echo "$f" | grep -Eq "$BLOCK_FILES"; then echo "✗ file type not allowed in the repo: $f"; bad=1; continue; fi
  if [ "${1:-}" = "--all" ]; then content=$(tr -d '\000' < "$f"); else content=$($GIT show ":$f" 2>/dev/null | tr -d '\000'); fi
  if [ -f "$LOCAL_PATTERNS" ]; then
    while IFS= read -r lp; do
      case "$lp" in ''|'#'*) continue ;; esac
      hits=$(printf '%s\n' "$content" | grep -niF -- "$lp" | grep -v 'secret-scan:ignore' | head -3)
      if [ -n "$hits" ]; then echo "✗ $f contains a string from .git/secret-patterns:"; printf '%s\n' "$hits" | cut -c1-160 | sed 's/^/    /'; bad=1; fi
    done < "$LOCAL_PATTERNS"
  fi
  for p in "${PATTERNS[@]}"; do
    hits=$(printf '%s\n' "$content" | grep -nE -- "$p" | grep -v 'secret-scan:ignore' | grep -vE 'YOUR_[A-Z0-9_]+_KEY' | head -3)
    if [ -n "$hits" ]; then
      echo "✗ possible secret in $f (pattern $p):"; printf '%s\n' "$hits" | cut -c1-160 | sed 's/^/    /'; bad=1
    fi
  done
done <<< "$files"

if [ $bad = 1 ]; then
  echo; echo "Blocked. Move secrets to the Surge config argument or the Scriptable Keychain (see SECURITY.md)."; echo "False positive? Append  secret-scan:ignore  to the line."
  exit 1
fi
exit 0
