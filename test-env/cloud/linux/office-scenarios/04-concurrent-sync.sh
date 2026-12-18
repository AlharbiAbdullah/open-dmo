#!/usr/bin/env bash
# Scenario 4 — concurrency probe: all four machines log + sync at the same
# moment. Per-user activity files make merge conflicts rare by design; this
# hunts races in the pull→push window (non-fast-forward pushes, crashes).
# A sync that fails ONCE but succeeds on retry = finding worth logging.
# A sync that crashes or corrupts state = bug. The hub must NEVER be left
# staged-dirty (the office-git receive serializer's whole job).
source "$(dirname "$0")/lib.sh"

echo "== Scenario 4: 4-way concurrent sync =="
wait_ready

STAMP="$(date +%s)"
read -r -a agents <<<"$(employees_list)"
pids=()
for who in "${agents[@]}"; do
	(
		x "$who" employee log status_update --subject "concurrent-$STAMP-$who" >/dev/null
		x "$who" office sync >/dev/null 2>"/tmp/sync-$who.err"
	) &
	pids+=($!)
done

first_pass_failures=()
for i in "${!pids[@]}"; do
	if ! wait "${pids[$i]}"; then
		first_pass_failures+=("${agents[$i]}")
	fi
done

if [ "${#first_pass_failures[@]}" -gt 0 ]; then
	echo "  ⚠ first-pass sync failed on: ${first_pass_failures[*]} (expected under contention — retrying)"
	for who in "${first_pass_failures[@]}"; do
		cat "/tmp/sync-$who.err" 2>/dev/null | sed 's/^/    │ /' || true
		x "$who" office sync >/dev/null || fail "$who: sync still failing after retry — real bug"
	done
fi

# Every machine syncs once more, then must see all four entries.
for who in "${agents[@]}"; do
	x "$who" office sync >/dev/null
done
for who in "${agents[@]}"; do
	for other in "${agents[@]}"; do
		state_grep "$who" "concurrent-$STAMP-$other" system/activity ||
			fail "$who is missing $other's concurrent entry"
	done
done
pass "all 4 concurrent entries converged on all 4 machines"

# The B2 postcondition, measured, not assumed: the hub tree is clean, and no
# sync ever hit the "staged changes" rejection.
hub_clean || fail "the hub office tree is dirty after the concurrent wave — receive serializer broken"
for who in "${agents[@]}"; do
	if grep -q "Working directory has staged changes" "/tmp/sync-$who.err" 2>/dev/null; then
		fail "$who's sync hit the staged-changes rejection — B2 regressed"
	fi
done
pass "hub tree clean after the wave; no staged-changes rejection anywhere"

echo "Scenario 4 PASSED (first-pass failures: ${#first_pass_failures[@]})"
