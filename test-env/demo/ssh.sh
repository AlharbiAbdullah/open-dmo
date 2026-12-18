#!/usr/bin/env bash
# Log into a demo seat as that employee: ./ssh.sh [seat], default the drive
# seat. Lands you in a root login shell — the employee state (~/.open-dmo)
# and the opendmo binary live in /root on the cast machines.
source "$(dirname "$0")/lib.sh"

who="${1:-$DRIVER}"
ip="$(seat_ip "$who")"
[ -n "$ip" ] || die "no machine for seat $who (run ./up.sh)"
echo "logging into opendmo-$who — $(seat_name "$who")"
exec ssh -t -i "$CAST_KEY" -o StrictHostKeyChecking=no \
	-o UserKnownHostsFile=/dev/null -o LogLevel=ERROR \
	"$SSH_USER@$ip" sudo -i
