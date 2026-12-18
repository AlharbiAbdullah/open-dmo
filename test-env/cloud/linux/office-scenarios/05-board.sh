#!/usr/bin/env bash
# Scenario 5 — the Board: a task enters the data-engineering backlog, the
# manager assigns it, the assignee drives it across the kanban, a member
# cannot approve their own work (the authority gate), the manager approves,
# and every machine sees the same state.
# Cast: 4135 = platform manager, 4186 = assignee (member).
source "$(dirname "$0")/lib.sh"

echo "== Scenario 5: Board kanban + authority gate =="
wait_ready

# Enter on the department backlog (no --employee = ownerless, at queued).
id="$(x 4135 task add --title "Profile the Q3 HR extract" \
	--department data-engineering-data-platform --capability data-engineer |
	sed -n 's/^Created \([^ ]*\) .*/\1/p')"
[ -n "$id" ] || fail "could not create the backlog task"
x 4135 task move "$id" --to assigned --employee 4186 >/dev/null
x 4135 office sync >/dev/null
pass "task created on the backlog and assigned to 4186 (id: $id)"

x 4186 office sync >/dev/null
x 4186 board show | grep -qF "Profile the Q3 HR extract" || fail "task not on 4186's board after sync"
x 4186 task move "$id" --to in-progress >/dev/null
x 4186 task move "$id" --to review >/dev/null
x 4186 task list | grep -F "$id" | grep -qw review || fail "task not in review for 4186"
x 4186 office sync >/dev/null
pass "assignee drove the task assigned → in-progress → review"

if x 4186 task move "$id" --to done >/dev/null 2>&1; then
	fail "a member approved their own task — the authority gate is broken"
fi
pass "review → done refused for the member assignee (needs lead+)"

x 4135 office sync >/dev/null
x 4135 task move "$id" --to done >/dev/null
x 4135 task list | grep -F "$id" | grep -qw done || fail "task not done for the manager"
x 4135 office sync >/dev/null
pass "manager approved review → done"

# The owner sees the same final state after sync; the audit trail carries
# every transition.
x 4186 office sync >/dev/null
x 4186 task list | grep -F "$id" | grep -qw done || fail "the owner cannot see their task done"
state_grep 4135 "workflow_transition" system/activity || fail "transitions missing from the activity audit trail"
pass "owner and manager see the final state; every move is on the audit trail"

echo "Scenario 5 PASSED"
