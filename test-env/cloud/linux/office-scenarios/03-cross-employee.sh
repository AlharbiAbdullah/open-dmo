#!/usr/bin/env bash
# Scenario 3 — cross-employee handoff across machines: Rakan (4135, data
# engineering) hands work to Khalid (4105, governance, different machine);
# Khalid receives it on the Board, walks it through the door (handoff cards
# are born at queued), drives it, and approves it as the governance manager.
source "$(dirname "$0")/lib.sh"

echo "== Scenario 3: cross-employee Board handoff + manager gate =="
wait_ready

# Rakan opens work he owns, then hands it to Khalid for governance review.
src="$(x 4135 task add --title "PDPL review of the Q3 sharing plan" \
	--employee 4135 --department data-engineering-data-platform --capability data-platform-manager |
	sed -n 's/^Created \([^ ]*\) .*/\1/p')"
[ -n "$src" ] || fail "could not create the source task"
x 4135 task handoff "$src" --employee 4105 --department data-governance-ndmo-compliance --capability data-governance-manager >/dev/null
x 4135 office sync >/dev/null
pass "4135 handed the review to 4105 ($src → downstream)"

x 4105 office sync >/dev/null
board="$(x 4105 board show)"
echo "$board" | grep -qF "PDPL review of the Q3 sharing plan" || fail "4105 does not see the handoff task on his board"
new="$(echo "$board" | sed -n 's/.*PDPL review of the Q3 sharing plan (\([^,]*\),.*/\1/p' | head -1)"
[ -n "$new" ] || fail "could not read the handoff task id off 4105's board"
pass "handoff task landed on the governance manager's board ($new)"

# Khalid drives it: door step first (born at queued), then the kanban, then
# the manager-gated approval (he holds manager authority in governance).
x 4105 task move "$new" --to assigned --employee 4105 >/dev/null
x 4105 task move "$new" --to in-progress >/dev/null
x 4105 task move "$new" --to review >/dev/null
x 4105 task move "$new" --to done >/dev/null
x 4105 task list | grep -F "$new" | grep -qw done || fail "4105 could not approve the handoff task"
x 4105 office sync >/dev/null
pass "4105 drove the handoff task to done through the manager gate"

x 4135 office sync >/dev/null
state_grep 4135 "handoff-to:$new" system/tasks || fail "the source task is not linked to the handoff"
state_grep 4135 "handoff" system/activity || fail "the handoff is missing from the activity trail"
pass "the handoff is linked both ways and on the audit trail"

echo "Scenario 3 PASSED"
