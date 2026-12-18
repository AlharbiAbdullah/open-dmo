#!/usr/bin/env bash
# The whole demo in one command: hub (L1) if it is not already up, the five
# cast seats (L3), then the story seeded onto the live Board (seed-story.sh).
# Rerunning is safe — both layers are idempotent and the seed skips an
# already-seeded office. ~10-15 min from nothing; ~2 min if the fleet exists.
source "$(dirname "$0")/lib.sh"
HUB_DIR="$LINUX_DIR/hub-installation"
CAST_DIR="$LINUX_DIR/cast-machines"

echo "==> 1/3 the hub (L1)"
if [ -z "$(gcloud --project "$PROJECT" compute instances list --filter='name=opendmo-lvl4-hub' --format='value(name)')" ]; then
	[ -f "$HUB_DIR/.env" ] || [ -n "${MODEL_API_KEY:-}" ] ||
		die "no hub and no office LLM key — put MODEL_API_KEY in $HUB_DIR/.env first (see L1 README)"
	(cd "$HUB_DIR" && ./provision.sh)
else
	echo "    hub already up"
fi

echo "==> 2/3 the cast (L3): ${SEATS[*]}"
(cd "$CAST_DIR" && ./provision-cast.sh "${SEATS[@]}")

echo "==> 3/3 the story"
"$DEMO_DIR/seed-story.sh"
