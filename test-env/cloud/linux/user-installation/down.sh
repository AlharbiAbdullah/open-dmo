#!/usr/bin/env bash
# Delete the user machine (stops billing). The hub is separate (../hub-installation).
set -euo pipefail
cd "$(dirname "$0")"
PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
# Delete each instance in ITS zone (a zone default here would silently miss
# a machine provisioned elsewhere).
found=""
while IFS=$'\t' read -r name zone; do
	[ -n "$name" ] || continue
	found=yes
	gcloud --project "$PROJECT" compute instances delete "$name" --zone "$zone" --quiet
done < <(gcloud --project "$PROJECT" compute instances list --filter='labels.opendmo=lvl4user' --format='value(name,zone.basename())' 2>/dev/null || true)
[ -n "$found" ] || { echo "no user machine to delete."; exit 0; }
echo "User machine deleted."
