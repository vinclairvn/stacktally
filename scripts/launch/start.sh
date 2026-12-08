#!/bin/sh
# Start stacktally. Works from the unzipped release (next to bin/) and from scripts/launch/ in a clone.
# Data folder: STACKTALLY_DATA if set, else ~/.stacktally.
dir=$(cd "$(dirname "$0")" && pwd)
[ -f "$dir/bin/stacktally.js" ] || dir="$dir/../.."
cd "$dir" || exit 1
command -v node >/dev/null 2>&1 || { echo "stacktally needs Node.js 22 or newer: https://nodejs.org" >&2; exit 1; }
node -e 'process.exit(parseInt(process.versions.node)>=22?0:1)' >/dev/null 2>&1 || { echo "stacktally needs Node.js 22 or newer. Download it from https://nodejs.org" >&2; exit 1; }
exec node bin/stacktally.js "$@"
