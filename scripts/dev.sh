#!/usr/bin/env bash
# Builds the server and the browser table, then runs the game on this computer.
# usage: scripts/dev.sh          (only this computer can reach it)
#        SEPTICA_ADDR=any scripts/dev.sh   (other devices on the network can reach it)
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
blood="${BLOOD:-$HOME/.blood/bin/blood}"
cd "$root"
[ -d web/host ] && [ -f web/host/host.js ] || scripts/fetch-ui-host.sh
"$blood" build server.main -o out/septica-server
scripts/build-web.sh table table out/web
echo
echo "Septica is at http://127.0.0.1:8787  (Ctrl-C stops it)"
SEPTICA_WEB=out/web exec ./out/septica-server
