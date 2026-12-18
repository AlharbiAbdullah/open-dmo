#!/usr/bin/env bash
# THE story, as a function. Source, don't execute. The caller provides the
# transport: `x <seat> <opendmo args...>` plus ok/die and DRIVER/SEATS
# (seed-story.sh brings the GCP fleet from lib.sh; verify-local.sh runs the
# same shape on sandboxed HOMEs). Everything here is real opendmo commands
# run as the seat that owns the move — the Board state, activity audit
# trail, and attribution all come out genuine.
#
# The setting: the data-architecture-modeling department is onboarding the
# MoL HR extract — assessing the source schema, defining the standards
# mapping, and modeling it into the platform. The manager (4114) creates and
# assigns all the work; the department has no other lead+ seat in the cast.
#
# When it returns, the Board is mid-week:
#   done         the source schema assessment, driven end to end (the history)
#   review       the standards mapping, waiting for a lead+ human approval
#   in-progress  the conceptual model, owned by the senior drive seat
#   assigned     the platform-standards mapping, high priority, on the senior
#   queued       the decision log, ownerless on the department backlog
#   queued       the classification sign-off, handed off to governance
#
# One-shot per office: a task's history cannot be un-lived, so a second run
# skips without touching the Board (reset = recreate the hub).

ARCH=data-architecture-modeling
GOV=data-governance-ndmo-compliance
task_id() { sed -n 's/^Created \([^ ]*\) .*/\1/p'; }

seed_story() {
	x "$DRIVER" office sync >/dev/null
	if x "$DRIVER" task list | grep -qF "MoL HR extract"; then
		ok "the story is already on this office's Board — leaving it as it is (reset: recreate the hub, see README.md)"
		return 0
	fi

	echo "==> act 1: history — the source schema assessment, lived end to end"
	local a b c d e
	# integration-standards-architect: the capability must match the
	# assignee's agent row (4116 holds it), or ownership breaks.
	a="$(x 4114 task add --title "Assess the MoL HR extract source schema" \
		--department "$ARCH" --capability integration-standards-architect | task_id)"
	[ -n "$a" ] || die "could not create the assessment task"
	x 4114 task move "$a" --to assigned --employee 4116 >/dev/null
	x 4114 office sync >/dev/null
	x 4116 office sync >/dev/null
	x 4116 task move "$a" --to in-progress >/dev/null
	x 4116 task move "$a" --to review >/dev/null
	x 4116 office sync >/dev/null
	x 4114 office sync >/dev/null
	x 4114 task move "$a" --to done >/dev/null
	x 4114 office sync >/dev/null
	ok "done: $a (created 4114, worked 4116, approved 4114 — a full audit trail)"

	echo "==> act 2: the standards mapping reaches review (the approval is YOURS to give live)"
	b="$(x 4114 task add --title "Define the integration standards mapping for the MoL HR extract" \
		--department "$ARCH" --capability integration-standards-architect --priority high | task_id)"
	[ -n "$b" ] || die "could not create the standards-mapping task"
	x 4114 task move "$b" --to assigned --employee 4159 >/dev/null
	x 4114 office sync >/dev/null
	x 4159 office sync >/dev/null
	x 4159 task move "$b" --to in-progress >/dev/null
	x 4159 task move "$b" --to review >/dev/null
	x 4159 office sync >/dev/null
	ok "review: $b (4159 submitted; review -> done is a human lead+ stamp)"

	echo "==> act 3: the conceptual model is on the senior's desk, in progress"
	c="$(x 4114 task add --title "Draft the conceptual data model for the MoL HR extract" \
		--department "$ARCH" --capability data-modeler --due "$(date -d '+3 days' +%F)" | task_id)"
	[ -n "$c" ] || die "could not create the conceptual-model task"
	x 4114 task move "$c" --to assigned --employee "$DRIVER" >/dev/null
	x 4114 office sync >/dev/null
	x "$DRIVER" office sync >/dev/null
	x "$DRIVER" task move "$c" --to in-progress >/dev/null
	x "$DRIVER" office sync >/dev/null
	ok "in-progress: $c (owned by $DRIVER — drive it to review live, or ask the agent)"

	echo "==> act 4: the platform-standards mapping lands on the senior, high priority"
	d="$(x 4114 task add --title "Map the HR extract schema to platform standards" \
		--department "$ARCH" --capability data-modeler --priority high --due "$(date -d '+2 days' +%F)" | task_id)"
	[ -n "$d" ] || die "could not create the schema-mapping task"
	x 4114 task move "$d" --to assigned --employee "$DRIVER" >/dev/null
	x 4114 office sync >/dev/null
	ok "assigned: $d (waiting for $DRIVER to start it)"

	echo "==> act 5: the decision log sits ownerless on the department backlog"
	e="$(x 4114 task add --title "Document the HR extract modeling decisions" \
		--department "$ARCH" --capability data-modeler --priority low | task_id)"
	[ -n "$e" ] || die "could not create the decision-log task"
	x 4114 office sync >/dev/null
	ok "queued: $e (no owner — the backlog; any department member can pick it up)"

	echo "==> act 6: governance is asked to sign off — a cross-department handoff"
	x 4114 task handoff "$b" --employee 4105 --department "$GOV" \
		--capability data-governance-manager >/dev/null
	x 4114 office sync >/dev/null
	ok "handoff: $b -> a linked sign-off task owned by 4105 in $GOV"

	echo "==> everyone syncs; the office converges"
	local who
	for who in "${SEATS[@]}"; do
		x "$who" office sync >/dev/null
	done
	ok "all seats see the same Board"
}
