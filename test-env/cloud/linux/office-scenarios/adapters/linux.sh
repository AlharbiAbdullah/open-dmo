# Adapter: the cast machines stood up by ../cast-machines/provision-cast.sh
# (source via lib.sh). Employees are GCP VMs (opendmo-<who>) reached over raw
# ssh with the cast control key; employee state lives in /root, so commands run
# under sudo. Layer 4 (office-scenarios) drives these; Layer 3 (cast-machines)
# owns the machines and the key.

LINUX_DIR="$TEST_ENV_ROOT/cast-machines"
PROJECT="${OPENDMO_GCP_PROJECT:-open-dmo}"
SSH_USER=opendmo

# One gcloud lookup per machine per run, cached (scenarios issue dozens of
# commands; a lookup per command would dominate the wall clock). `list
# --filter=name` finds the machine in whatever region it runs (the roster is
# spread across regions to get past the per-region IP quota), so no zone here.
declare -A _IP
_ip() {
	if [ -z "${_IP[$1]:-}" ]; then
		_IP[$1]="$(gcloud --project "$PROJECT" compute instances list --filter="name=opendmo-$1" \
			--format='value(networkInterfaces[0].accessConfigs[0].natIP)')"
	fi
	echo "${_IP[$1]}"
}

_ssh() {
	local who="$1"
	shift
	ssh -i "$LINUX_DIR/.keys/control_ed25519" -o StrictHostKeyChecking=no \
		-o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 -o LogLevel=ERROR \
		"$SSH_USER@$(_ip "$who")" "$@"
}

_sudo() { # _sudo <who> <command string>
	local who="$1"
	shift
	_ssh "$who" "sudo bash -lc $(printf '%q' "$*")"
}

# The suite's four-seat cast, from the shipped office roster:
#   4135 Rakan Al-Dossari    manager, data-engineering-data-platform
#   4186 Abdulaziz Al-Wabel  member (junior data engineer), same department
#   4184 Ahmad Al-Ballaa     lead, same department
#   4105 Khalid Al-Qahtani   manager, data-governance-ndmo-compliance
employees_list() { echo "4135 4186 4184 4105"; }

x() {
	local who="$1"
	shift
	_sudo "$who" "$(printf '%q ' opendmo "$@")"
}

x_act() {
	local who="$1" agent="$2"
	shift 2
	_sudo "$who" "OPENDMO_MODE=act OPENDMO_AUTO_APPROVE=1 $(printf '%q ' opendmo employee ask "$agent" "$*")"
}

state_has_file() {
	_sudo "$1" "test -f /root/.open-dmo/$(printf '%q' "$2")"
}

# Write stdin to the state dir (entity overlays); stdin flows through ssh+sudo.
state_write() {
	_sudo "$1" "mkdir -p \"\$(dirname /root/.open-dmo/$(printf '%q' "$2"))\" && cat > /root/.open-dmo/$(printf '%q' "$2")"
}

state_rm() {
	_sudo "$1" "rm -f /root/.open-dmo/$(printf '%q' "$2")"
}

state_grep() {
	_sudo "$1" "grep -rqF -- $(printf '%q' "$2") /root/.open-dmo/$(printf '%q' "$3")"
}

# Any HTTP response counts as reachable (401 from an authed endpoint is
# still "the office can reach its LLM").
llm_reachable() {
	_sudo 4135 "curl -s --max-time 5 -o /dev/null ${MODEL_ENDPOINT:-https://openrouter.ai/api/v1}/models"
}

# The hub's office tree must be CLEAN (no staged/dirty state) — a wedged hub
# rejects every future push office-wide. Reached with the L1 control key.
hub_clean() {
	local hub_dir="$TEST_ENV_ROOT/hub-installation"
	local hub_ip
	hub_ip="$(gcloud --project "$PROJECT" compute instances list --filter="name=opendmo-lvl4-hub" \
		--format='value(networkInterfaces[0].accessConfigs[0].natIP)')"
	[ -n "$hub_ip" ] || return 1
	[ -z "$(ssh -i "$hub_dir/.keys/control_ed25519" -o StrictHostKeyChecking=no \
		-o UserKnownHostsFile=/dev/null -o ConnectTimeout=10 -o LogLevel=ERROR \
		"opendmo@$hub_ip" 'git -C ~/opendmo-hub/office status --porcelain')" ]
}
