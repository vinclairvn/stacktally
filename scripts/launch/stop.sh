#!/bin/sh
# Stop the stacktally server for the default data folder (or the one in STACKTALLY_DATA).
dir=$(cd "$(dirname "$0")" && pwd)
[ -f "$dir/bin/stacktally.js" ] || dir="$dir/../.."
cd "$dir" || exit 1
exec node bin/stacktally.js stop "$@"
