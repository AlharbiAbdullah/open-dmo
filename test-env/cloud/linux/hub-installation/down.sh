#!/usr/bin/env bash
# Delete the hub VM (stops billing). Leaves .keys and .build alone.
set -euo pipefail
cd "$(dirname "$0")"
PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
# Delete each instance in ITS zone (the label finds it wherever it runs; a
# zone default here would silently miss a hub provisioned elsewhere).
found=""
while IFS=$'\t' read -r name zone; do
	[ -n "$name" ] || continue
	found=yes
	gcloud --project "$PROJECT" compute instances delete "$name" --zone "$zone" --quiet
done < <(gcloud --project "$PROJECT" compute instances list --filter='labels.opendmo=lvl4hub' --format='value(name,zone.basename())' 2>/dev/null || true)
[ -n "$found" ] || { echo "no hub instance to delete."; exit 0; }
echo "Hub deleted."
