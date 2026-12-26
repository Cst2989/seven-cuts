#!/usr/bin/env bash
# Builds a Blood UI package to WebAssembly and stages it with the browser host.
# usage: scripts/build-web.sh PACKAGE PACKAGE_DIR OUTDIR
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
pkg="$1"; dir="$2"; out="$3"
blood="${BLOOD:-$HOME/.blood/bin/blood}"
mkdir -p "$root/$out"
cd "$root"
"$blood" build "$pkg" --cdylib --target wasm32-unknown-unknown -o "$out/surface.wasm"
cp web/host/* "$out/"
cp "$dir"/web/* "$out/"
# a page that brings its own socket script needs the host opened up for it
if [ -f "$out/net.js" ]; then python3 scripts/patch-ui-host.py "$out"; fi
echo "staged $pkg in $out"
