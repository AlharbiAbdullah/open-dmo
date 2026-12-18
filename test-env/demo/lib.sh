#!/usr/bin/env bash
# Shared demo plumbing. Source, don't execute.
#
# The demo owns NO infrastructure: the hub comes from L1
# (../cloud/linux/hub-installation) and the seat machines from L3
# (../cloud/linux/cast-machines). This file only knows how to reach them:
# seat -> IP (one gcloud lookup, cached) and `x <seat> <opendmo args...>`
# over ssh with the L3 control key, same contract as the L4 adapter.
set -euo pipefail

DEMO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
LINUX_DIR="$(cd "$DEMO_DIR/../cloud/linux" && pwd)"
CAST_KEY="$LINUX_DIR/cast-machines/.keys/control_ed25519"
PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
SSH_USER=opendmo

# The demo cast: four employees at work plus the senior seat you drive.
# All five are shipped seats — the office data already lives on the hub.
#   4105  Khalid Al-Qahtani   manager, data-governance-ndmo-compliance
#   4114  Nasser Al-Amri      manager, data-architecture-modeling
#   4116  Saad Al-Bishi       integration / data standards architect
#   4157  Osama Al-Turki      senior data modeler  <- the drive seat
#   4159  Nawaf Al-Rabiah     junior integration standards analyst
SEATS=(4105 4114 4116 4157 4159)
DRIVER=4157

seat_name() {
	case "$1" in
	4105) echo "Khalid Al-Qahtani (governance manager)" ;;
	4114) echo "Nasser Al-Amri (architecture manager)" ;;
	4116) echo "Saad Al-Bishi (standards architect)" ;;
	4157) echo "Osama Al-Turki (senior data modeler)" ;;
	4159) echo "Nawaf Al-Rabiah (junior standards analyst)" ;;
	*) echo "seat $1" ;;
	esac
}

# One gcloud lookup per machine per run, cached (the seed issues dozens of
# commands). The seats spread across regions, so find by name, not zone.
declare -A _IP
seat_ip() {
	if [ -z "${_IP[$1]:-}" ]; then
		_IP[$1]="$(gcloud --project "$PROJECT" compute instances list --filter="name=opendmo-$1" \
			--format='value(networkInterfaces[0].accessConfigs[0].natIP)')"
	fi
	echo "${_IP[$1]}"
}

_ssh() {
	local who="$1"
	shift
	ssh -i "$CAST_KEY" -o StrictHostKeyChecking=no \
		-o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 -o LogLevel=ERROR \
		"$SSH_USER@$(seat_ip "$who")" "$@"
}

# Employee state lives in /root on the cast machines, so opendmo runs under
# sudo with a login shell (PATH picks up /root/.local/bin).
x() {
	local who="$1"
	shift
	_ssh "$who" "sudo bash -lc $(printf '%q' "$(printf '%q ' opendmo "$@")")"
}

seat_joined() {
	_ssh "$1" "sudo test -f /root/.open-dmo/me.md"
}

ok() { echo "  ✔ $*"; }
die() {
	echo "  ✘ $*" >&2
	exit 1
}
