#!/usr/bin/env bash
# Layer 1 — the pure open-dmo hub on ONE GCP VM. No employee machines.
#
# Stands up the knowledge hub the real product way (install the binary from
# the payload served over the private net, then `opendmo hub create`), then
# overlays the 13-department shipped office in office/ so the hub ships
# filled with a real org, not just the base pack. `hub create` seeds the base
# pack itself; the overlay replaces its departments with the shipped office
# (office data ONLY) and pushes. Workflows and Board tasks are NOT overlaid:
# the pack already ships the task workflow plus the domain skeletons an
# office adopts itself.
#
# The office is an editable starting point: a real admin edits
# departments/*/*.yaml (employees, agents, assets) right on the hub (~/opendmo-hub/office is a checked-out
# working tree) and commits. Layer 2 (../user-installation) is how a person
# then joins this hub. hub create runs with --shared-key so the join file
# carries the office key — that is what L2-L4 authenticate with.
#
# Prereqs:  gcloud auth login (billing-linked project);  MODEL_API_KEY in .env
# Cost:     1 e2-micro ~ $7/month, billed by the second.  ./down.sh stops it.
set -euo pipefail
cd "$(dirname "$0")"
HERE="$(pwd)"
ROOT="$(cd ../../../.. && pwd)"       # repo root
SHARED="$ROOT/test-env/shared"        # cloud-init shapes, reused

MODEL_API_KEY="${MODEL_API_KEY:-$(grep -s '^MODEL_API_KEY=' .env | tail -1 | cut -d= -f2 || true)}"
MODEL_ENDPOINT="${MODEL_ENDPOINT:-https://openrouter.ai/api/v1}"
MODEL_ID="${MODEL_ID:-deepseek/deepseek-v4-pro}"

PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
ZONE="${OPENDMO_GCP_ZONE:-us-central1-a}"
MACHINE="${OPENDMO_GCP_MACHINE:-e2-micro}"
IMAGE_FLAGS=(--image-family ubuntu-2404-lts-amd64 --image-project ubuntu-os-cloud)
LABEL="opendmo=lvl4hub"          # note: distinct from the old cloudenv label
SSH_USER=opendmo
PORT=8930

command -v gcloud >/dev/null || { echo "install the Google Cloud CLI first (and: gcloud auth login)"; exit 1; }
gcloud config get-value account >/dev/null 2>&1 || { echo "gcloud is not authenticated — run: gcloud auth login"; exit 1; }
[ -n "$MODEL_API_KEY" ] || { echo "MODEL_API_KEY is required for $MODEL_ENDPOINT (put it in .env or export it)"; exit 1; }

GC() { gcloud --project "$PROJECT" "$@"; }
SSH() { ssh -i .keys/control_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 "$SSH_USER@$1" "${@:2}"; }
SCP() { scp -q -i .keys/control_ed25519 -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null "$2" "$SSH_USER@$1:$3"; }

# Same settling-VM retry the employee joins learned: a step can fail
# transiently right after cloud-init reports done.
retry() { local n="$1" s="$2"; shift 2; local i=1; until "$@"; do [ "$i" -ge "$n" ] && return 1; echo "    (attempt $i/$n failed; retry in ${s}s)" >&2; sleep "$s"; i=$((i + 1)); done; }
instance_ip() { GC compute instances describe "$1" --zone "$ZONE" --format='get(networkInterfaces[0].accessConfigs[0].natIP)'; }
instance_private_ip() { GC compute instances describe "$1" --zone "$ZONE" --format='get(networkInterfaces[0].networkIP)'; }
wait_ready() { until SSH "$1" 'cloud-init status --wait >/dev/null 2>&1; rc=$?; [ $rc -eq 0 ] || [ $rc -eq 2 ]'; do sleep 5; done; }

echo "==> 1/5 control key"
mkdir -p .keys .build
[ -f .keys/control_ed25519 ] || ssh-keygen -t ed25519 -N "" -f .keys/control_ed25519 -C opendmo-hub >/dev/null
PUBKEY="$(cat .keys/control_ed25519.pub)"

echo "==> 2/5 release payload"
PAYLOAD="$ROOT/packages/coding-agent/binaries"
if [ ! -f "$PAYLOAD/opendmo-linux-x64.tar.gz" ]; then
	(cd "$ROOT" && ./scripts/build-binaries.sh --skip-install --skip-deps)
fi
cp "$ROOT/scripts/install.sh" "$PAYLOAD/"

echo "==> 3/5 hub instance"
if ! GC compute instances describe opendmo-lvl4-hub --zone "$ZONE" >/dev/null 2>&1; then
	GC compute instances create opendmo-lvl4-hub --zone "$ZONE" --machine-type "$MACHINE" \
		"${IMAGE_FLAGS[@]}" --labels "$LABEL" \
		--metadata-from-file user-data="$SHARED/cloud-init/hub.yaml" \
		--metadata ssh-keys="$SSH_USER:$PUBKEY" >/dev/null
fi
HUB_IP="$(instance_ip opendmo-lvl4-hub)"
HUB_PRIVATE="$(instance_private_ip opendmo-lvl4-hub)"
echo "    hub: $HUB_IP (private $HUB_PRIVATE)"
wait_ready "$HUB_IP"

# Payload server + install the binary + `opendmo hub create` (working-tree
# repo, office key, join file — the product way since setup-hub.sh retired).
SSH "$HUB_IP" mkdir -p "/home/$SSH_USER/payload"
for f in opendmo-linux-x64.tar.gz SHA256SUMS install.sh; do SCP "$HUB_IP" "$PAYLOAD/$f" "/home/$SSH_USER/payload/$f"; done
SSH "$HUB_IP" sudo bash -s <<-EOF
	cat > /etc/systemd/system/opendmo-payload.service <<'UNIT'
	[Unit]
	Description=open-dmo release payload server
	After=network.target
	[Service]
	ExecStart=/usr/bin/python3 -m http.server $PORT --directory /home/$SSH_USER/payload --bind $HUB_PRIVATE
	Restart=always
	[Install]
	WantedBy=multi-user.target
	UNIT
	systemctl daemon-reload
	systemctl enable --now opendmo-payload.service
EOF
SSH "$HUB_IP" "curl -fsSL http://$HUB_PRIVATE:$PORT/install.sh | OPENDMO_INSTALL_URL=http://$HUB_PRIVATE:$PORT bash" >/dev/null
SSH "$HUB_IP" "PATH=\"\$HOME/.local/bin:\$PATH\" opendmo hub create \
	--entity 'DMO Office' --endpoint '$MODEL_ENDPOINT' --model '$MODEL_ID' \
	--host '$HUB_PRIVATE' --shared-key ${MODEL_API_KEY:+--api-key "'$MODEL_API_KEY'"}" >/dev/null

echo "==> 4/5 seed the shipped office"
# hub create already seeded the base pack; overlay the shipped office onto it —
# ON A FRESH HUB ONLY. A rerun over a LIVE office must never replace
# departments/: the office's own edits (new agent rows, org changes) are the
# product, and reseeding silently reverts them.
if SSH "$HUB_IP" 'git -C ~/opendmo-hub/office log --oneline 2>/dev/null | grep -vq "hub: initial seed\|office LLM config"'; then
	echo "    live office detected (commits beyond the seed) — leaving departments/ alone"
else
	SSH "$HUB_IP" 'rm -rf ~/office-seed && mkdir -p ~/office-seed'
	tar -C office -cf - departments | SSH "$HUB_IP" 'tar -C ~/office-seed -xf -'
	seed_hub() {
		SSH "$HUB_IP" bash -s <<-'SEED'
			set -euo pipefail
			HUB="$HOME/opendmo-hub/office"
			W="$(mktemp -d)"
			git clone -q "$HUB" "$W"
			rm -rf "$W/departments"
			cp -r "$HOME/office-seed/departments" "$W/departments"
			git -C "$W" add -A
			git -C "$W" -c user.name=hub -c user.email=hub@open-dmo.local commit -q -m "hub: seed office" || true
			git -C "$W" push -q origin main
			rm -rf "$W" "$HOME/office-seed"
		SEED
	}
	retry 5 15 seed_hub
fi

echo "==> 5/5 join file"
SSH "$HUB_IP" cat "/home/$SSH_USER/opendmo-hub/system/office-join.yaml" > .build/office-join.yaml
# Rewrite the private hub_url to the PUBLIC ip so a user machine anywhere can join.
HUB_USER="$(SSH "$HUB_IP" 'id -un' | tr -d '\r')"
sed -i "s#^hub_url:.*#hub_url: ${HUB_USER}@${HUB_IP}:opendmo-hub/office#" .build/office-join.yaml
echo "    wrote .build/office-join.yaml (hand this to ../user-installation)"

echo ""
GC compute instances list --filter="labels.$LABEL" --format="table(name, networkInterfaces[0].accessConfigs[0].natIP:label=PUBLIC_IP, zone.basename(), status)"
echo ""
echo "Hub is up with the shipped office. Next:"
echo "  ssh -i .keys/control_ed25519 $SSH_USER@$HUB_IP 'git -C ~/opendmo-hub/office log --oneline'"
echo "  ../user-installation/provision.sh      stand up a user machine and join by hand"
echo "  ./down.sh                              delete the hub (stops billing)"
