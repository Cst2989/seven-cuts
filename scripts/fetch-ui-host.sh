#!/usr/bin/env bash
# Downloads Blood's browser host scripts at the pinned compiler version into web/host/.
set -euo pipefail
tag="v0.0.23"
root="$(cd "$(dirname "$0")/.." && pwd)"
base="https://raw.githubusercontent.com/anomalyco/blood/$tag"
mkdir -p "$root/web/host"
for f in abi.js trap.js host.js window.js render.js editor.js; do
    curl -fsSL "$base/pkg/ui/web/js/$f" -o "$root/web/host/$f"
done
curl -fsSL "$base/pkg/ui/linux/shaders.wgsl.inc" -o "$root/web/host/ui.wgsl"
echo "fetched Blood UI host $tag into web/host"
