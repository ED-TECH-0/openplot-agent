#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"
VM_DIR="$(cd .. && pwd)"
ROOT_DIR="$(cd ../.. && pwd)"

cp "$ROOT_DIR/reference/opd.c" ./opd.c
trap 'rm -f ./opd.c' EXIT

IMAGE_NAME="openplot-alpine-x86"
CONTAINER_NAME="openplot-alpine-build"
OUT_TAR="$VM_DIR/alpine-rootfs.tar"
OUT_FLAT="$VM_DIR/alpine-rootfs-flat"
OUT_FSJSON="$VM_DIR/alpine-fs.json"

docker build --platform linux/386 --rm -t "$IMAGE_NAME" .
docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true
docker create --platform linux/386 -t -i --name "$CONTAINER_NAME" "$IMAGE_NAME"
docker export "$CONTAINER_NAME" -o "$OUT_TAR"
docker rm -f "$CONTAINER_NAME" >/dev/null 2>&1 || true

tar -f "$OUT_TAR" --delete ".dockerenv" 2>/dev/null || true

python3 "$VM_DIR/tools/fs2json.py" --zstd --out "$OUT_FSJSON" "$OUT_TAR"
mkdir -p "$OUT_FLAT"
python3 "$VM_DIR/tools/copy-to-sha256.py" --zstd "$OUT_TAR" "$OUT_FLAT"

echo "Built:"
ls -lh "$OUT_FSJSON" "$OUT_TAR"
echo "Flat dir size: $(du -sh "$OUT_FLAT" | cut -f1)"
