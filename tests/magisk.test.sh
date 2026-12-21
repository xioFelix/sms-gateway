#!/usr/bin/env bash
# Build from the public source bundle, compare both ZIPs and check deployment isolation.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
python3 android/magisk/build.py "$tmp/first"
python3 - "$tmp" <<'PY'
import hashlib
from pathlib import Path
import sys
from zipfile import ZipFile

tmp = Path(sys.argv[1])
for path in (tmp / 'first').glob('*.zip'):
    with ZipFile(path) as z:
        assert z.testzip() is None and len(z.namelist()) == len(set(z.namelist()))
        assert {'LICENSE', 'NOTICE'} <= set(z.namelist())
        if path.name.endswith('-source.zip'):
            z.extractall(tmp / 'src')
            continue
        assert b'id=sms_gateway_xio\n' in z.read('module.prop')
        assert {'action.sh', 'service.sh', 'customize.sh', 'uninstall.sh', 'webroot/index.html'} <= set(z.namelist())
        # WebUI X can reuse assets across modules if their filenames collide.
        assets = {'sms-gateway-xio.css', 'sms-gateway-xio.js'}
        webroot = {n for n in z.namelist() if n.startswith('webroot/')}
        assert webroot == {'webroot/' + n for n in assets | {'index.html'}}
        html = z.read('webroot/index.html').decode()
        assert 'href="sms-gateway-xio.css"' in html and 'src="sms-gateway-xio.js"' in html
        for line in z.read('files.sha256').decode().splitlines():
            digest, name = line.split('  ', 1)
            assert hashlib.sha256(z.read(name)).hexdigest() == digest
PY
printf 'local-only\n' > "$tmp/src/module/access.conf"
python3 "$tmp/src/build.py" "$tmp/rebuilt"
for file in "$tmp"/first/*; do cmp "$file" "$tmp/rebuilt/${file##*/}"; done
echo '  ok   Magisk source rebuild, manifest, local file exclusion'

cat >"$tmp/adb" <<'ADB'
#!/usr/bin/env bash
case "$*" in
  get-state) echo device ;;
  *"su -c 'id'"*) echo 'uid=0(root)' ;;
  *sms_gateway_xio*) echo "$LAYOUT" ;;
  *) echo "unexpected command" >>"$WRITES"; exit 1 ;;
esac
ADB
chmod +x "$tmp/adb"
export ADB="$tmp/adb" WRITES="$tmp/writes"
# Keep all effects of the test in the sandbox even if a guard regresses.
mkdir -p "$tmp/project/tools"
cp tools/deploy.sh tools/deploy.conf "$tmp/project/tools/"
cd "$tmp/project"
git init -q
export SURGE_DIR="$tmp/ios" SCRIPTABLE_DIR="$tmp/ios"
mkdir -p "$SURGE_DIR"
for name in module migration; do
  for target in android all; do
    if LAYOUT="$name" bash tools/deploy.sh "$target" >"$tmp/log" 2>&1; then exit 1; fi
    grep -q "Android layout: $name" "$tmp/log"
    test ! -e "$WRITES"
  done
done
echo '  ok   classic deploy stops before writing to managed or migrating devices'
