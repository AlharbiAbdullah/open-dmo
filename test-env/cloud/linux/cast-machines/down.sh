#!/usr/bin/env bash
# Delete the cast machines (stops their billing), across every region they run
# in. The hub (L1) and the shipped office data on it are untouched — this
# layer is machines only, so there is nothing else to undo.
set -euo pipefail
cd "$(dirname "$0")"
PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
list="$(gcloud --project "$PROJECT" compute instances list --filter='labels.opendmo=lvl4cast' --format='value(name,zone.basename())' 2>/dev/null || true)"
if [ -z "$list" ]; then echo "no cast machines to delete."; exit 0; fi
while read -r name zone; do
	[ -n "$name" ] || continue
	gcloud --project "$PROJECT" compute instances delete "$name" --zone "$zone" --quiet &
done <<<"$list"
wait
echo "Cast machines deleted."
