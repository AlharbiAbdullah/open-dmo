#!/usr/bin/env bash
# Layer 3 — stand up the machines that make the shipped office LIVE.
#
# One GCP VM per shipped seat (employees 4101-4191), each joining the L1 hub
# as that employee (real install + join, with the settling-VM retry).
# This layer is MACHINES ONLY: the office data — departments, employees,
# agents, assets — already ships with Layer 1; there is nothing to add or
# reset. The day-to-day work (tasks on the Board) is Layer 4
# (../office-scenarios), driven against these machines.
#
# The roster and every name come straight from the shipped office
# (../hub-installation/office/departments/*/employees.yaml) — one source of
# truth, no cast list to keep in sync.
#
#   ./provision-cast.sh                 every shipped seat (91 VMs, 12 regions)
#   ./provision-cast.sh 4105 4106 4136  just the seats a scenario needs
#
# Order: ../hub-installation up  ->  ./provision-cast.sh (this)  ->
#        walk ../office-scenarios/scenarios.md
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd ../../../.. && pwd)"
SHARED="$ROOT/test-env/shared"
OFFICE="../hub-installation/office"
JOIN_FILE="../hub-installation/.build/office-join.yaml"

PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
HUB_ZONE="${OPENDMO_GCP_ZONE:-us-central1-a}"    # where the hub lives
MACHINE="${OPENDMO_GCP_MACHINE:-e2-micro}"
IMAGE_FLAGS=(--image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud)
LABEL="opendmo=lvl4cast"
SSH_USER=opendmo
PORT=8930

# The roster IS the shipped office: parse id + name from every department's
# employees.yaml. Ids are quoted numbers ("4101"); names are plain scalars.
declare -A NAMES
while IFS=$'\t' read -r id name; do
	NAMES[$id]="$name"
done < <(awk '
	/^  - id: /   { id = $3; gsub(/"/, "", id); next }
	/^    name: / { if (id != "") { sub(/^    name: /, ""); print id "\t" $0; id = "" } }
' "$OFFICE"/departments/*/employees.yaml)
[ "${#NAMES[@]}" -gt 0 ] || { echo "no employees parsed from $OFFICE/departments/*/employees.yaml"; exit 1; }

# Seats to stand up: the args, or the whole office.
if [ "$#" -gt 0 ]; then
	EMPLOYEES=("$@")
	for e in "${EMPLOYEES[@]}"; do
		[ -n "${NAMES[$e]:-}" ] || { echo "unknown seat \"$e\" — not in $OFFICE/departments/*/employees.yaml"; exit 1; }
	done
else
	mapfile -t EMPLOYEES < <(printf '%s\n' "${!NAMES[@]}" | sort)
fi

# Each region caps external IPs at 8, so the office is spread across twelve;
# all share the global default VPC, so a machine in any region still reaches
# the hub's private ip for the payload. Central gets only six seats — the hub
# and the L2 user machine live there. The bucket is derived from the seat
# number (4101-4106 central, then eight per region in id order), so a seat
# always lands in the same region no matter which subset runs.
ZONES=(us-east5-c us-east1-b us-west1-a us-south1-a us-east4-a us-west2-a
	us-west3-a us-west4-a europe-west4-a northamerica-northeast1-a
	northamerica-northeast2-a europe-west1-b)
zone_of() {
	case "$1" in
	41[0-9][0-9]) ;;
	*) echo us-central1-a; return ;;         # a renamed seat: central, mind the quota
	esac
	local idx=$((10#$1 - 4101))
	if ((idx < 6)); then echo "${ZONES[0]}"; return; fi
	local bucket=$(((idx - 6) / 8 + 1))
	((bucket >= ${#ZONES[@]})) && bucket=$((${#ZONES[@]} - 1))
	echo "${ZONES[$bucket]}"
}

command -v gcloud >/dev/null || { echo "install the Google Cloud CLI first"; exit 1; }
[ -f "$JOIN_FILE" ] || { echo "no join file at $JOIN_FILE — run ../hub-installation/provision.sh first"; exit 1; }
GC() { gcloud --project "$PROJECT" "$@"; }
SSH() { ssh -i .keys/control_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 "$SSH_USER@$1" "${@:2}"; }
SCP() { scp -q -i .keys/control_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null "$2" "$SSH_USER@$1:$3"; }
SCPROOT() { SCP "$1" "$2" "/home/$SSH_USER/.push.tmp"; SSH "$1" "sudo mv /home/$SSH_USER/.push.tmp '$3' && sudo chown root:root '$3'"; }
retry() { local n="$1" s="$2"; shift 2; local i=1; until "$@"; do [ "$i" -ge "$n" ] && return 1; echo "    (attempt $i/$n failed; VM settling, retry in ${s}s)" >&2; sleep "$s"; i=$((i + 1)); done; }
# Zone-agnostic (machines are spread across regions): find by name across all zones.
exists() { [ -n "$(GC compute instances list --filter="name=opendmo-$1" --format='value(name)')" ]; }
instance_ip() { GC compute instances list --filter="name=opendmo-$1" --format='value(networkInterfaces[0].accessConfigs[0].natIP)'; }
wait_ready() { until SSH "$1" 'cloud-init status --wait >/dev/null 2>&1; rc=$?; [ $rc -eq 0 ] || [ $rc -eq 2 ]'; do sleep 5; done; }

HUB_PRIVATE="$(GC compute instances describe opendmo-lvl4-hub --zone "$HUB_ZONE" --format='get(networkInterfaces[0].networkIP)' 2>/dev/null || true)"
[ -n "$HUB_PRIVATE" ] || { echo "the hub (opendmo-lvl4-hub) is not up — run ../hub-installation/provision.sh first"; exit 1; }

echo "==> control key"
mkdir -p .keys
[ -f .keys/control_ed25519 ] || ssh-keygen -t ed25519 -N "" -f .keys/control_ed25519 -C opendmo-cast >/dev/null
PUBKEY="$(cat .keys/control_ed25519.pub)"

echo "==> cast machines: ${#EMPLOYEES[@]} seat(s) (parallel create, spread across regions)"
for e in "${EMPLOYEES[@]}"; do
	if ! exists "$e"; then
		GC compute instances create "opendmo-$e" --zone "$(zone_of "$e")" --machine-type "$MACHINE" \
			"${IMAGE_FLAGS[@]}" --labels "$LABEL" \
			--metadata-from-file user-data="$SHARED/cloud-init/employee.yaml" \
			--metadata ssh-keys="$SSH_USER:$PUBKEY" >/dev/null &
	fi
done
wait

# Each machine installs from the hub payload and joins as its seat. State
# lands in /root (the adapter reads /root/.open-dmo via sudo). Idempotent
# join, wrapped in the settling-VM retry.
join_one() { # join_one <ip> <name> <employee>
	SCPROOT "$1" "$JOIN_FILE" /root/office-join.yaml &&
		SCPROOT "$1" "$SHARED/join-employee.sh" /root/join-employee.sh &&
		SSH "$1" sudo bash /root/join-employee.sh "'$2'" "'$3'" "http://$HUB_PRIVATE:$PORT"
}

# Joins run in bounded-parallel batches: 91 serial cloud-init waits would be
# hours of wall clock, and the concurrent push storm is exactly what the
# hub's receive serializer (system/office-git) must absorb.
JOIN_JOBS="${OPENDMO_JOIN_JOBS:-12}"
join_seat() { # join_seat <employee>
	local e="$1" ip tries=0
	# Absorb the API's eventual consistency: a just-created instance can list
	# with an empty external IP for a few seconds.
	ip="$(instance_ip "$e")"
	while [ -z "$ip" ] && [ "$tries" -lt 3 ]; do
		sleep 5
		tries=$((tries + 1))
		ip="$(instance_ip "$e")"
	done
	if [ -z "$ip" ]; then
		# The create failed (quota, capacity) — say so instead of ssh-spinning
		# on an empty address forever.
		echo "    FAILED $e — no instance (create failed? check: gcloud compute operations list)" >&2
		return 1
	fi
	echo "    -- $e (${NAMES[$e]}) @ $ip [$(zone_of "$e")]"
	wait_ready "$ip"
	if retry 6 15 join_one "$ip" "${NAMES[$e]}" "$e"; then
		echo "    ok $e"
	else
		echo "    FAILED $e" >&2
		return 1
	fi
}

echo "==> join the office ($JOIN_JOBS at a time)"
# Reap every child exactly once via a completion counter — `jobs -rp` lists
# only RUNNING jobs, so a fast failure could otherwise exit the drain loop
# unreaped and untallied.
fails=0
launched=0
reaped=0
for e in "${EMPLOYEES[@]}"; do
	join_seat "$e" &
	launched=$((launched + 1))
	while [ $((launched - reaped)) -ge "$JOIN_JOBS" ]; do
		wait -n || fails=$((fails + 1))
		reaped=$((reaped + 1))
	done
done
while [ "$reaped" -lt "$launched" ]; do
	wait -n || fails=$((fails + 1))
	reaped=$((reaped + 1))
done
[ "$fails" -eq 0 ] || { echo "$fails seat(s) failed to join — rerun with those seats as args (idempotent)."; exit 1; }

echo ""
GC compute instances list --filter="labels.$LABEL" --format="table(name, networkInterfaces[0].accessConfigs[0].natIP:label=PUBLIC_IP, status)"
echo ""
echo "The office is staffed and live. Run the day-to-day operation:"
echo "  ../office-scenarios/scenarios.md    the protocol to walk by hand"
echo "  ./down.sh                           delete the cast machines"
