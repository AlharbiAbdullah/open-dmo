#!/usr/bin/env bash
# Scenario 6 — the full Board loop end to end, on data-engineering-data-platform:
# a task enters the backlog → the manager assigns it → the assignee works it
# → submit → the member cannot self-approve (authority gate) → the lead sends
# it back for rework → resubmit → the manager approves → a downstream handoff
# to governance → the activity trail carries the employee at each hop.
# Cast: 4135 = manager, 4186 = assignee (member), 4184 = lead,
# 4105 = governance manager.
source "$(dirname "$0")/lib.sh"

echo "== Scenario 6: full Board loop =="
wait_ready

# 1. Work enters the data-engineering backlog.
id="$(x 4135 task add --title "Build the customer-360 pipeline" \
	--department data-engineering-data-platform --capability data-engineer |
	sed -n 's/^Created \([^ ]*\) .*/\1/p')"
[ -n "$id" ] || fail "could not create the backlog task"
pass "task entered the backlog ($id)"

# 2. The manager assigns it to 4186.
x 4135 task move "$id" --to assigned --employee 4186 >/dev/null
x 4135 office sync >/dev/null
pass "manager assigned it to 4186 (capability data-engineer)"

# 3. 4186 picks it up, works it, submits for review.
x 4186 office sync >/dev/null
x 4186 task move "$id" --to in-progress >/dev/null
x 4186 task move "$id" --to review >/dev/null
x 4186 task list | grep -F "$id" | grep -qw review || fail "4186 could not submit for review"
pass "4186 worked it to review"

# 4. 4186 (a member) cannot approve his own work.
if x 4186 task move "$id" --to done >/dev/null 2>&1; then
	fail "member self-approved — the authority gate is broken"
fi
x 4186 office sync >/dev/null
pass "self-approval refused for the member (needs lead+)"

# 5. The lead (4184) sends it back for a fix, 4186 resubmits, the manager approves.
x 4184 office sync >/dev/null
x 4184 task move "$id" --to in-progress >/dev/null
x 4184 office sync >/dev/null
pass "lead sent it back for rework"
x 4186 office sync >/dev/null
x 4186 task move "$id" --to review >/dev/null
x 4186 office sync >/dev/null
x 4135 office sync >/dev/null
x 4135 task move "$id" --to done >/dev/null
# Assert on THIS task (task list is flat + un-scoped), not a per-column count:
# earlier scenarios leave their own done tasks around.
x 4135 task list | grep -F "$id" | grep -qw done || fail "manager could not approve"
x 4135 office sync >/dev/null
pass "manager approved review → done"

# 6. Downstream handoff: governance follow-up to 4105.
x 4135 task handoff "$id" --employee 4105 --department data-governance-ndmo-compliance --capability data-governance-manager >/dev/null
x 4135 office sync >/dev/null
x 4105 office sync >/dev/null
x 4105 board show | grep -qF "Build the customer-360 pipeline" || fail "4105 did not receive the downstream handoff"
pass "downstream handoff landed on governance"

# 7. The audit trail carries the employee at each hop.
state_grep 4135 '"employee":"4186"' system/activity ||
	fail "the assignee's employee context is missing from the activity trail"
state_grep 4135 "workflow_transition" system/activity || fail "transitions missing from the audit trail"
pass "the loop is on the audit trail with employee context"

echo "Scenario 6 PASSED"
