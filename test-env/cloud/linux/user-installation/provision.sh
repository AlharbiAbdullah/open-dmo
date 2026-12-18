#!/usr/bin/env bash
# Layer 2 — ONE user machine, so you can live the real end-user experience.
#
# This does NOT auto-join. It stands up a blank VM and hands you the join file,
# then prints the exact commands a real employee runs by hand: install the
# binary, `employee create`, configure me.md, pair an agent. The point is to feel
# the first-run flow, not to script it away.
#
# Requires the hub from ../hub-installation to be up (it reads that hub's
# join file and private ip). Run ../hub-installation/provision.sh first.
set -euo pipefail
cd "$(dirname "$0")"
ROOT="$(cd ../../../.. && pwd)"
SHARED="$ROOT/test-env/shared"
JOIN_FILE="../hub-installation/.build/office-join.yaml"

PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
ZONE="${OPENDMO_GCP_ZONE:-us-central1-a}"
MACHINE="${OPENDMO_GCP_MACHINE:-e2-micro}"
IMAGE_FLAGS=(--image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud)
LABEL="opendmo=lvl4user"
SSH_USER=opendmo
PORT=8930

command -v gcloud >/dev/null || { echo "install the Google Cloud CLI first"; exit 1; }
[ -f "$JOIN_FILE" ] || { echo "no join file at $JOIN_FILE — run ../hub-installation/provision.sh first"; exit 1; }
GC() { gcloud --project "$PROJECT" "$@"; }
SSH() { ssh -i .keys/control_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 "$SSH_USER@$1" "${@:2}"; }
SCP() { scp -q -i .keys/control_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null "$2" "$SSH_USER@$1:$3"; }
wait_ready() { until SSH "$1" 'cloud-init status --wait >/dev/null 2>&1; rc=$?; [ $rc -eq 0 ] || [ $rc -eq 2 ]'; do sleep 5; done; }

HUB_PRIVATE="$(GC compute instances describe opendmo-lvl4-hub --zone "$ZONE" --format='get(networkInterfaces[0].networkIP)' 2>/dev/null || true)"
[ -n "$HUB_PRIVATE" ] || { echo "the hub (opendmo-lvl4-hub) is not up — run ../hub-installation/provision.sh first"; exit 1; }

echo "==> control key"
mkdir -p .keys
[ -f .keys/control_ed25519 ] || ssh-keygen -t ed25519 -N "" -f .keys/control_ed25519 -C opendmo-user >/dev/null
PUBKEY="$(cat .keys/control_ed25519.pub)"

echo "==> user machine (blank — nothing installed)"
if ! GC compute instances describe opendmo-lvl4-user --zone "$ZONE" >/dev/null 2>&1; then
	GC compute instances create opendmo-lvl4-user --zone "$ZONE" --machine-type "$MACHINE" \
		"${IMAGE_FLAGS[@]}" --labels "$LABEL" \
		--metadata-from-file user-data="$SHARED/cloud-init/employee.yaml" \
		--metadata ssh-keys="$SSH_USER:$PUBKEY" >/dev/null
fi
USER_IP="$(GC compute instances describe opendmo-lvl4-user --zone "$ZONE" --format='get(networkInterfaces[0].accessConfigs[0].natIP)')"
echo "    user machine: $USER_IP"
wait_ready "$USER_IP"

echo "==> hand you the join file (as an admin would email it)"
SCP "$USER_IP" "$JOIN_FILE" "/home/$SSH_USER/office-join.yaml"

cat <<STEPS

The user machine is up, with the join file on it and NOTHING else installed.
Now live the first-run experience. SSH in:

  ssh -i $(pwd)/.keys/control_ed25519 $SSH_USER@$USER_IP

Then, on the machine, run these yourself (this is the real employee flow):

  # 1. install AND join in one run — the command a real employee gets
  curl -fsSL http://$HUB_PRIVATE:$PORT/install.sh | OPENDMO_INSTALL_URL=http://$HUB_PRIVATE:$PORT \\
    bash -s -- --join ~/office-join.yaml --employee 4191 --name "Hamzah Al-Juraid"
  exec \$SHELL -l                     # pick up the new PATH
  #    any shipped seat works: 4101 (CDO) ... 4191; names in the hub's departments/*/employees.yaml
  #    (to feel each stage separately: run the same line without --join/--employee/--name,
  #     then: opendmo employee create --join ~/office-join.yaml)

  # 2. look around — the office and the Board, from your seat
  opendmo office show    # the whole org you just joined
  opendmo board show     # the Board from your seat
  opendmo employee agents
  opendmo                # the TUI, same seat

  # 3. this is where you configure: your me.md lives at ~/.open-dmo/me.md

Delete it when done:  ./down.sh
STEPS
