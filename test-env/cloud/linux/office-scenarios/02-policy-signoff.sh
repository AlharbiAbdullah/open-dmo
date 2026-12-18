#!/usr/bin/env bash
# Scenario 2 — real-LLM deliverable: Khalid's (4105) governance-manager agent
# drafts the Data Governance Policy, he signs it, syncs, and Rakan (4135) can
# read the signed version on his machine. Needs the office LLM reachable;
# self-skips otherwise.
source "$(dirname "$0")/lib.sh"

echo "== Scenario 2: policy draft (real LLM) + sign-off =="
wait_ready

# This live suite REQUIRES the office LLM (a silent skip would let a
# misconfigured office read as green). Set OPENDMO_ALLOW_LLM_SKIP=1 for a
# loud, deliberate skip on offline environments.
if ! llm_reachable; then
	if [ "${OPENDMO_ALLOW_LLM_SKIP:-}" = 1 ]; then
		echo "  ⚠ SKIPPED: office LLM endpoint not reachable (OPENDMO_ALLOW_LLM_SKIP=1)"
		exit 0
	fi
	fail "office LLM endpoint not reachable from the employee machines"
fi

x_act 4105 1200-GOVR-4105 \
	"Draft our Data Governance Policy now. Steps: (1) filesystem.read system/templates/governance-policy.md and system/entity.md; (2) knowledge-base.lookup OPEN-DMO-GOV-002 and OPEN-DMO-GOV-004 for citations; (3) filesystem.write the COMPLETED policy markdown (every template section, canonical + framework IDs cited inline, entity placeholders kept where entity.md is unfilled) to system/output/governance-policy/v1.md. Then confirm the path you wrote."

state_has_file 4105 system/output/governance-policy/v1.md || fail "policy not written"
state_grep 4105 "OPEN-DMO" system/output/governance-policy/v1.md || fail "no canonical citations"
pass "policy drafted with citations"

# Sign the CURRENT version: when the model's draft carries its own
# frontmatter, sign preserves it as a new human-authored version first —
# so assert on the deliverable dir, not a pinned vN.md.
x 4105 employee sign governance-policy >/dev/null
state_grep 4105 "status: signed" system/output/governance-policy || fail "not signed"
x 4105 office sync >/dev/null
pass "signed and synced"

x 4135 office sync >/dev/null
state_grep 4135 "status: signed" system/output/governance-policy ||
	fail "4135 cannot read the signed policy on his machine"
pass "signed policy visible on the platform manager's machine"

echo "Scenario 2 PASSED"
