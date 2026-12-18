#!/usr/bin/env bash
# The demo at a glance: hub, the five seats, and the Board as the drive seat
# sees it.
source "$(dirname "$0")/lib.sh"

hub_ip="$(gcloud --project "$PROJECT" compute instances list --filter='name=opendmo-lvl4-hub' \
	--format='value(networkInterfaces[0].accessConfigs[0].natIP)')"
if [ -n "$hub_ip" ]; then
	echo "hub   opendmo-lvl4-hub  $hub_ip"
else
	echo "hub   DOWN (run ./up.sh)"
fi

echo "cast:"
for who in "${SEATS[@]}"; do
	ip="$(seat_ip "$who")"
	mark=""
	[ "$who" = "$DRIVER" ] && mark="  <- the drive seat"
	if [ -n "$ip" ]; then
		joined=no
		seat_joined "$who" 2>/dev/null && joined=yes
		printf '  %s  %-15s joined=%-3s %s%s\n' "$who" "$ip" "$joined" "$(seat_name "$who")" "$mark"
	else
		printf '  %s  DOWN            %s%s\n' "$who" "$(seat_name "$who")" "$mark"
	fi
done

if [ -n "$hub_ip" ] && seat_joined "$DRIVER" 2>/dev/null; then
	echo ""
	echo "the Board ($(seat_name "$DRIVER")):"
	x "$DRIVER" office sync >/dev/null 2>&1 || true
	x "$DRIVER" board show
fi
