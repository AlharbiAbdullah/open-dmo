#!/usr/bin/env bash
# Delete the five demo seat machines (stops their billing). Other cast
# machines and the hub are untouched; pass --hub to delete the hub too —
# that erases the office, tasks and all, which is also how you reset the
# demo story for a fresh seed.
source "$(dirname "$0")/lib.sh"

for who in "${SEATS[@]}"; do
	found="$(gcloud --project "$PROJECT" compute instances list --filter="name=opendmo-$who" \
		--format='value(name,zone.basename())')"
	[ -n "$found" ] || continue
	read -r name zone <<<"$found"
	gcloud --project "$PROJECT" compute instances delete "$name" --zone "$zone" --quiet &
done
wait
echo "Demo seats deleted."

if [ "${1:-}" = "--hub" ]; then
	(cd "$LINUX_DIR/hub-installation" && ./down.sh)
fi
