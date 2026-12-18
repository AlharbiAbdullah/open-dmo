#!/usr/bin/env bash
# Preview the installer vocabulary locally — a specimen page of every term.ts
# primitive plus composed hub-create and employee-join transcripts, rendered
# by the real functions. Review install screens before any release goes out.
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

"$REPO_ROOT/node_modules/.bin/tsx" --tsconfig "$REPO_ROOT/tsconfig.json" \
  "$REPO_ROOT/packages/coding-agent/scripts/preview-install.ts" "$@"
