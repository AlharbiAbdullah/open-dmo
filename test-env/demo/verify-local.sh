#!/usr/bin/env bash
# Verify the demo story WITHOUT GCP: replay story.sh against sandboxed HOMEs
# joined to a local bare hub (no VMs, no LLM, no billing), then walk every
# walkthrough.md beat — including the two authority refusals — and assert
# the outcomes. Run it after editing story.sh or walkthrough.md; green here
# means the cloud seed and the live performance are legal against the engine.
#
# The engine runs from source via tsx, so it needs a checkout with
# node_modules. A bare worktree can point elsewhere:
#   OPENDMO_DEPS_ROOT=~/projects/open-dmo ./verify-local.sh
set -euo pipefail

DEMO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$DEMO_DIR/../.." && pwd)"
DEPS="${OPENDMO_DEPS_ROOT:-$ROOT}"
TSX="$DEPS/node_modules/.bin/tsx"
[ -x "$TSX" ] || {
	echo "no tsx at $TSX — run npm install --ignore-scripts there, or point" >&2
	echo "OPENDMO_DEPS_ROOT at a checkout that has node_modules." >&2
	exit 1
}

RIG="$(mktemp -d "${TMPDIR:-/tmp}/opendmo-demo-rig-XXXXXX")"
trap 'rm -rf "$RIG"' EXIT
HUB="$RIG/hub.git"
echo "rig: $RIG"

git init --bare --initial-branch=main -q "$HUB"
JOIN="$RIG/office-join.yaml"
cat >"$JOIN" <<EOF
hub_url: $HUB
entity: Demo DMO
llm:
  endpoint: http://localhost:9/v1
  model: none
EOF

CLI() { # CLI <home> <args...>
	local home="$1"
	shift
	HOME="$home" "$TSX" --tsconfig "$DEPS/tsconfig.json" \
		"$DEPS/packages/coding-agent/src/cli.ts" "$@"
}

# story.sh contract: x/ok/die + SEATS/DRIVER (lib.sh's cast, local transport).
SEATS=(4105 4114 4116 4157 4159)
DRIVER=4157
x() {
	local who="$1"
	shift
	CLI "$RIG/$who" "$@"
}
ok() { echo "  ✔ $*"; }
die() {
	echo "  ✘ $*" >&2
	exit 1
}

echo "==> join the five seats (first join seeds the hub from the bundled packs)"
for who in "${SEATS[@]}"; do
	mkdir -p "$RIG/$who"
	CLI "$RIG/$who" employee create --join "$JOIN" --employee "$who" >/dev/null
	echo "    joined $who"
done

source "$DEMO_DIR/story.sh"
seed_story

echo "==> assert the mid-week Board"
list="$(x "$DRIVER" task list)"
assert_state() { # assert_state <title-fragment> <state>
	echo "$list" | grep -F "$1" | grep -qw "$2" || die "'$1' is not at $2"
	ok "$1 -> $2"
}
assert_state "Assess the MoL HR extract source schema" done
assert_state "Define the integration standards mapping" review
assert_state "Draft the conceptual data model" in-progress
assert_state "Map the HR extract schema" assigned
assert_state "Document the HR extract modeling decisions" queued
assert_state "Handoff: Define the integration standards mapping" queued

echo "==> assert a second seed skips without duplicating"
before="$(x "$DRIVER" task list | wc -l)"
(seed_story) >/dev/null 2>&1 || die "second seed_story run failed (it should skip cleanly)"
after="$(x "$DRIVER" task list | wc -l)"
[ "$before" = "$after" ] || die "a second seed duplicated tasks ($before -> $after)"
ok "second seed skipped cleanly, Board untouched"

id_of() { echo "$list" | grep -F "$1" | head -1 | awk '{print $1}'; }
declog="$(id_of "Document the HR extract modeling decisions")"
schema="$(id_of "Map the HR extract schema")"
model="$(id_of "Draft the conceptual data model")"
mapping="$(id_of "Define the integration standards mapping for the MoL HR extract")"
[ -n "$declog" ] && [ -n "$schema" ] && [ -n "$model" ] && [ -n "$mapping" ] || die "could not extract task ids"

echo "==> beat 2: the senior picks the decision log off the backlog"
x "$DRIVER" task move "$declog" --to assigned >/dev/null
x "$DRIVER" office sync >/dev/null
ok "self-pickup allowed (department edge)"

echo "==> beat 3: the senior starts the schema mapping"
x "$DRIVER" task move "$schema" --to in-progress >/dev/null
ok "assignee started their own task"

echo "==> beat 5: submit, then the wall"
x "$DRIVER" task move "$model" --to review >/dev/null
if x "$DRIVER" task move "$model" --to done >/dev/null 2>&1; then
	die "a member approved their own work — the authority gate is broken"
fi
x "$DRIVER" office sync >/dev/null
ok "review submitted; self-approve refused (lead+ human stamp required)"

echo "==> beat 6: the manager approves"
x 4114 office sync >/dev/null
x 4114 board pending | grep -qF "Define the integration standards mapping" || die "standards mapping not in board pending for the manager"
x 4114 task move "$mapping" --to done >/dev/null
x 4114 task move "$model" --to done >/dev/null
x 4114 office sync >/dev/null
ok "manager stamped both reviews done"

echo "==> beat 7: governance drives its handoff thread"
x 4105 office sync >/dev/null
signoff="$(x 4105 task list | grep -F "Handoff: Define the integration standards mapping" | head -1 | awk '{print $1}')"
[ -n "$signoff" ] || die "handoff task not visible to 4105"
x 4105 task move "$signoff" --to assigned --employee 4105 >/dev/null
x 4105 task move "$signoff" --to in-progress >/dev/null
x 4105 task move "$signoff" --to review >/dev/null
x 4105 task move "$signoff" --to done >/dev/null
x 4105 office sync >/dev/null
ok "governance manager drove the sign-off queued -> done"

echo "==> beat 8: convergence + audit"
x "$DRIVER" office sync >/dev/null
x "$DRIVER" task list | grep -F "$signoff" | grep -qw done || die "the drive seat does not see the sign-off done"
grep -rqF "handoff-to:$signoff" "$RIG/$DRIVER/.open-dmo/system/tasks" || die "handoff back-ref missing on the source task"
grep -rqF "workflow_transition" "$RIG/$DRIVER/.open-dmo/system/activity" || die "no transitions on the audit trail"
grep -rqF "human_approver" "$RIG/$DRIVER/.open-dmo/system/activity" || die "no human approver stamps on the audit trail"
ok "one office, one truth; the audit trail carries every move and stamp"

echo ""
echo "✔ demo story + walkthrough verified end to end"
