#!/bin/bash
set -eu
cd "$(dirname "$0")"
if [[ ! -x Toki-Dash.app/Contents/MacOS/Toki-Dash ]]; then
  scripts/build_dash.sh
fi
open "Toki-Dash.app"
