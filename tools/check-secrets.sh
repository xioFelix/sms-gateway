#!/usr/bin/env bash
# 提交前检查：发现疑似密钥就拒绝提交。
#   tools/check-secrets.sh          检查暂存区（git commit 时由钩子自动调用）
#   tools/check-secrets.sh --all    检查仓库里所有已跟踪文件
# 确实是误报时，在那一行末尾加注释  secret-scan:ignore
set -uo pipefail
cd "$(git rev-parse --show-toplevel)"

PATTERNS=(
  '[0-9A-Fa-f]{32}'                          # SM4 密钥（32 位十六进制）
  'sk-[A-Za-z0-9]{20,}'                      # DeepSeek / OpenAI 类 API key
  'tskey-[A-Za-z0-9-]{10,}'                  # Tailscale auth key
  'api\.day\.app/[A-Za-z0-9]{10,}'           # Bark 设备 key
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'       # 私钥
  '(password|passphrase|ca-passphrase)[[:space:]]*=[[:space:]]*[^[:space:],]{4,}'  # Surge MITM 口令等
  '1[3-9][0-9]{9}'                           # 大陆手机号
)
BLOCK_FILES='\.(p12|pfx|key|pem|mobileconfig)$|(^|/)\.env$'

if [ "${1:-}" = "--all" ]; then files=$(git ls-files); else files=$(git diff --cached --name-only --diff-filter=ACM); fi
[ -z "$files" ] && exit 0

bad=0
while IFS= read -r f; do
  [ -f "$f" ] || continue
  if echo "$f" | grep -Eq "$BLOCK_FILES"; then echo "✗ 不允许提交这类文件：$f"; bad=1; continue; fi
  if [ "${1:-}" = "--all" ]; then content=$(cat "$f"); else content=$(git show ":$f" 2>/dev/null); fi
  for p in "${PATTERNS[@]}"; do
    hits=$(printf '%s\n' "$content" | grep -nE -- "$p" | grep -v 'secret-scan:ignore' | grep -vE 'YOUR_[A-Z0-9_]+_KEY' | head -3)
    if [ -n "$hits" ]; then
      echo "✗ $f 里疑似有密钥（规则 $p）："; printf '%s\n' "$hits" | cut -c1-160 | sed 's/^/    /'; bad=1
    fi
  done
done <<< "$files"

if [ $bad = 1 ]; then
  echo; echo "已阻止提交。把密钥移到 Surge 配置的 argument 或 Scriptable 钥匙串里；确定是误报就在该行加  secret-scan:ignore"
  exit 1
fi
exit 0
