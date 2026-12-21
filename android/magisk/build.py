"""Build the installable Magisk module and its self-contained source archive."""
from hashlib import sha256
from pathlib import Path
import re
import sys
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parent
MODULE = ROOT / "module"
DEX_SHA256 = "45334e90fc4af4b1ae2dce7abb9ec5fa6bc3746986a6c93a0f9d355250ce1cd0"  # public repair.dex checksum, secret-scan:ignore
# Only explicitly listed files belong in an installer, even in a dirty checkout.
RUNTIME = (
    "META-INF/com/google/android/update-binary",
    "META-INF/com/google/android/updater-script",
    "module.prop", "skip_mount", "customize.sh", "service.sh", "action.sh", "uninstall.sh",
    "scripts/common.sh", "scripts/ctl", "scripts/net.sh", "scripts/health.sh",
    "scripts/repair.dex", "webroot/index.html", "webroot/sms-gateway-xio.js", "webroot/sms-gateway-xio.css",
)
SOURCES = (
    "README.md", "README.zh-CN.md", "build.py", "java/ListenerRepair.java",
    "tests/net.sh", "tests/ui.cjs",
)


def read(base, name):
    path = base / name
    if path.is_symlink() or not path.resolve().is_relative_to(base):
        raise ValueError(f"Unexpected path: {name}")
    return path.read_bytes()


def archive(path, files):
    with ZipFile(path, "w") as package:
        for name, content in sorted(files.items()):
            info = ZipInfo(name, (2026, 12, 21, 0, 0, 0))
            info.create_system = 3
            executable = name.endswith((".sh", "/ctl", "update-binary"))
            info.external_attr = (0o100755 if executable else 0o100644) << 16
            package.writestr(info, content, compress_type=ZIP_DEFLATED, compresslevel=9)
    return f"{sha256(path.read_bytes()).hexdigest()}  {path.name}\n"


def main(out):
    files = {name: read(MODULE, name) for name in RUNTIME}
    if sha256(files["scripts/repair.dex"]).hexdigest() != DEX_SHA256:
        raise ValueError("Unexpected repair.dex checksum")
    version = re.search(rb"(?m)^version=(v[0-9]+[.][0-9]+[.][0-9]+)$", files["module.prop"])
    if not version:
        raise ValueError("Expected version=vMAJOR.MINOR.PATCH")
    files["runtime.version"] = version[1] + b"\n"
    prefix = "SMS-Gateway-XIO-" + version[1].decode("ascii")
    legal = ROOT if (ROOT / "LICENSE").exists() else ROOT.parent.parent
    notices = {name: read(legal, name) for name in ("LICENSE", "NOTICE")}
    files.update(notices)
    files["files.sha256"] = "".join(
        f"{sha256(content).hexdigest()}  {name}\n"
        for name, content in sorted(files.items()) if not name.startswith("META-INF/")
    ).encode()
    source = {name: read(ROOT, name) for name in SOURCES}
    source.update(notices)
    source.update({"module/" + name: files[name] for name in RUNTIME})
    out.mkdir(parents=True, exist_ok=True)
    sums = archive(out / f"{prefix}.zip", files)
    sums += archive(out / f"{prefix}-source.zip", source)
    (out / "SHA256SUMS.txt").write_text(sums, encoding="ascii")
    print(sums, end="")


if __name__ == "__main__":
    main(Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "dist")
