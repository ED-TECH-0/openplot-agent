#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [ ! -f vm/alpine-fs.json ]; then
  echo "FAIL: vm/alpine-fs.json not found. Run vm/image/build.sh on a machine with Docker."
  exit 1
fi

if [ ! -d vm/alpine-rootfs-flat ]; then
  echo "FAIL: vm/alpine-rootfs-flat/ not found."
  exit 1
fi

python3 - <<'PY'
import json, os, sys

with open("vm/alpine-fs.json") as f:
    data = json.load(f)

root = data.get("fsroot", [])
found_opd = False
missing = []

def walk(entries, prefix=""):
    global found_opd
    for e in entries:
        name = e[1]
        full = f"{prefix}/{name}"
        if full == "/usr/local/bin/opd":
            found_opd = True
        if isinstance(e[6], list):
            walk(e[6], full)
        else:
            sha = e[6] if len(e) > 6 else None
            # fs2json stores content-addressed hash or symlink
            if isinstance(sha, str) and len(sha) >= 8 and not os.path.exists(os.path.join("vm/alpine-rootfs-flat", sha)):
                # check if it's a regular file (mode & 0o170000 == 0o100000)
                if (e[0] & 0o170000) == 0o100000:
                    missing.append((full, sha))

walk(root)
if not found_opd:
    print("FAIL: /usr/local/bin/opd not found in alpine-fs.json")
    sys.exit(1)
if missing:
    print(f"FAIL: {len(missing)} referenced files missing in vm/alpine-rootfs-flat/: {missing[:5]}")
    sys.exit(1)
print("OK: alpine-fs.json valid, /usr/local/bin/opd present, all flat files exist.")
PY
