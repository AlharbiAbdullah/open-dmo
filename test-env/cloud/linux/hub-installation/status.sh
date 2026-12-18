#!/usr/bin/env bash
# The hub at a glance: instance, payload server, seeded office, git log.
set -euo pipefail
cd "$(dirname "$0")"
PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
ZONE="${OPENDMO_GCP_ZONE:-us-central1-a}"
SSH_USER=opendmo
SSH() { ssh -i .keys/control_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 "$SSH_USER@$1" "${@:2}" 2>/dev/null; }

ip="$(gcloud --project "$PROJECT" compute instances describe opendmo-lvl4-hub --zone "$ZONE" --format='get(networkInterfaces[0].accessConfigs[0].natIP)' 2>/dev/null || true)"
[ -n "$ip" ] || { echo "no hub instance (run ./provision.sh)"; exit 0; }
priv="$(gcloud --project "$PROJECT" compute instances describe opendmo-lvl4-hub --zone "$ZONE" --format='get(networkInterfaces[0].networkIP)' 2>/dev/null)"
echo "hub  $ip"
echo -n "  payload: "; SSH "$ip" "curl -s --max-time 5 -o /dev/null -w '%{http_code}' http://$priv:8930/SHA256SUMS" || true; echo
echo "  seeded office (git log):"
SSH "$ip" 'git -C ~/opendmo-hub/office log --oneline | head -5' | sed 's/^/    /'
echo "  office departments on the hub (checked-out tree, no clone needed):"
SSH "$ip" 'ls ~/opendmo-hub/office/departments' | sed 's/^/    /'
