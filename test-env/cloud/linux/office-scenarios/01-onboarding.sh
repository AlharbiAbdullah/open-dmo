#!/usr/bin/env bash
# Scenario 1 — onboarding: four seats on four machines join one hub, see
# their computed agents, log work, sync, and each ends up seeing the whole
# office's activity.
# Cast: 4135 (platform manager), 4186 (junior engineer), 4184 (lead),
# 4105 (governance manager).
source "$(dirname "$0")/lib.sh"

echo "== Scenario 1: onboarding + activity visibility =="
wait_ready

for who in $(employees_list); do
	x "$who" employee agents >/dev/null || fail "$who: opendmo employee agents failed"
done
pass "all four machines are joined and see their computed agents"

x 4105 employee log policy_note --subject "Council requested classification alignment" --tags task >/dev/null
x 4184 employee log pipeline_note --subject "Q3 ingestion backfill scoped" --tags task >/dev/null
# Two sync waves: the first shares everyone's writes, the second delivers
# them everywhere (sync is pull-then-push, so early syncers miss later
# pushes within one wave — visible only on a truly fresh hub).
for _ in 1 2; do
	for who in $(employees_list); do
		x "$who" office sync >/dev/null
	done
done

state_grep 4135 "classification alignment" system/activity ||
	fail "4135 does not see 4105's activity after sync"
state_grep 4186 "ingestion backfill" system/activity ||
	fail "4186 does not see 4184's activity after sync"
pass "activity written on one machine is visible on the others after sync"

echo "Scenario 1 PASSED"
