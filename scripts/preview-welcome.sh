#!/usr/bin/env bash
# Preview the TUI welcome banner locally — every data state at several widths,
# in real theme colors, without publishing or touching a hub.
#
#   ./scripts/preview-welcome.sh                    # all states and widths
#   ./scripts/preview-welcome.sh --state full --width 100
#   ./scripts/preview-welcome.sh --plain            # uncolored layout grid
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

"$REPO_ROOT/node_modules/.bin/tsx" --tsconfig "$REPO_ROOT/tsconfig.json" \
  "$REPO_ROOT/packages/coding-agent/scripts/preview-welcome.ts" "$@"
