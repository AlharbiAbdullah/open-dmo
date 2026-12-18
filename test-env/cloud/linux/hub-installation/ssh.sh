#!/usr/bin/env bash
# SSH to the current hub without known_hosts pain. Test VMs are torn down and
# re-provisioned constantly, so GCP recycles IPs and host keys change every
# time — pinning them is noise here, not security. Keyed auth only.
set -euo pipefail
cd "$(dirname "$0")"
IP="$(gcloud --project "${OPENDMO_GCP_PROJECT:-open-dmo}" compute instances describe opendmo-lvl4-hub \
	--zone "${OPENDMO_GCP_ZONE:-us-central1-a}" \
	--format='get(networkInterfaces[0].accessConfigs[0].natIP)' 2>/dev/null)" || true
[ -n "${IP:-}" ] || { echo "no hub instance (run ./provision.sh)"; exit 1; }
exec ssh -i .keys/control_ed25519 \
	-o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null \
	opendmo@"$IP" "$@"
