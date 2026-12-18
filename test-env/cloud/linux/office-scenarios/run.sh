#!/usr/bin/env bash
# Layer 4 — the day-to-day operation. Runs the Board scenarios against the live
# cast machines (../cast-machines): tasks get created, land on the Board, get
# assigned, picked up, reviewed, approved, handed off. This is the office in
# motion. The office DATA already ships with Layer 1, so there is nothing to
# apply here — the operation just runs.
#
# Remapped 2026-07-12 to the noun-first CLI and the shipped 91-seat office
# (cast: 4135/4186/4184/4105 — see adapters/linux.sh). scenarios.md is the
# full 100-scenario protocol; this suite is the fast green/red regression.
#
# Prereqs, in order:
#   ../hub-installation/provision.sh    the hub + shipped office (all the data)
#   ../cast-machines/provision-cast.sh  the cast machines join and go live
#   ./run.sh [NN ...]                   this
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
export OPENDMO_TEST_ENV=linux
export MODEL_ENDPOINT="${MODEL_ENDPOINT:-https://openrouter.ai/api/v1}"
export MODEL_ID="${MODEL_ID:-deepseek/deepseek-v4-pro}"

# Office-blind guard: kernel code must never know an instance name.
repo_root="$(cd "$here/../../../.." && pwd)"
if grep -RInE '\b(alpha|beta)\b' "$repo_root/packages/coding-agent/src/opendmo" >/dev/null 2>&1; then
	echo "OFFICE-BLIND GUARD FAILED: entity names found in kernel code:" >&2
	grep -RInE '\b(alpha|beta)\b' "$repo_root/packages/coding-agent/src/opendmo" >&2
	exit 1
fi

# shellcheck source=lib.sh
source "$here/lib.sh"
wait_ready

scenarios=("$@")
if [ ${#scenarios[@]} -gt 0 ]; then
	for n in "${scenarios[@]}"; do echo ""; "$here/$n"-*.sh; done
else
	for s in "$here"/0*.sh; do echo ""; "$s"; done
fi
echo ""
echo "All scenarios done (the operation ran against the live cast)."
