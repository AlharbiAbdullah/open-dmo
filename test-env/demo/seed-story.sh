#!/usr/bin/env bash
# Seed the story onto the LIVE office. The acts live in story.sh (one source
# of truth, also replayed by verify-local.sh); this wrapper brings the GCP
# fleet transport from lib.sh and waits for the seats to be joined. An
# already-seeded office is skipped, so rerunning (or rerunning up.sh) is safe.
# When it finishes, walkthrough.md is the live performance that starts from
# exactly this Board.
source "$(dirname "$0")/lib.sh"
source "$DEMO_DIR/story.sh"

echo "==> the cast is at their desks"
for who in "${SEATS[@]}"; do
	for _ in $(seq 1 30); do
		seat_joined "$who" 2>/dev/null && continue 2
		sleep 2
	done
	die "$who never joined (run ./up.sh, or ../cloud/linux/cast-machines/provision-cast.sh ${SEATS[*]})"
done
ok "all five seats joined and reachable"

seed_story

echo ""
echo "The office is mid-week. The Board, as the drive seat sees it:"
echo ""
x "$DRIVER" board show
echo ""
echo "Next: walkthrough.md — the live performance starts here."
echo "  ./ssh.sh            log in as $(seat_name "$DRIVER")"
