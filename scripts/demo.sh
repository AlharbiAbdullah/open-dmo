#!/usr/bin/env bash
# open-dmo end-to-end demo (single host, sandboxed HOME): hub → fill the office
# → two employees join → policy draft (real LLM) + human sign-off → cross-employee
# Board handoff through the manager gate. Never touches your real ~/.open-dmo.
# Requires a reachable OpenAI-compatible endpoint (default: local Ollama with
# deepseek-v4-pro:cloud).
#
# The v2 model: employee + capability + department = agent; work lives on the
# Board; a cross-employee ask is a Board handoff.
set -euo pipefail

MODEL="${OPENDMO_DEMO_MODEL:-ollama/deepseek-v4-pro:cloud}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CLI="$ROOT/packages/coding-agent/dist/cli.js"
# The fixture office (8 employees, 5 departments) the demo provisions onto the hub,
# the same overlay the scenario suite applies (test-env/entities/alpha).
OFFICE="$ROOT/test-env/entities/alpha"
DEMO="$(mktemp -d "${TMPDIR:-/tmp}/opendmo-demo-XXXXXX")"
HUB="$DEMO/hub.git"

run_as() { # run_as <home> <args...>
	local home="$1"
	shift
	HOME="$home" node "$CLI" "$@"
}

echo "==> 1. Stand up the knowledge hub (bare repo; the first join seeds it)"
git init --bare --initial-branch=main -q "$HUB"
JOIN="$DEMO/office-join.yaml"
cat >"$JOIN" <<JOINEOF
hub_url: $HUB
entity: Demo DMO
llm:
  endpoint: http://localhost:11434/v1
  model: deepseek-v4-pro:cloud
JOINEOF
echo "    hub: $HUB"

echo "==> 2. Provision the office (bootstrap seat seeds the hub, overlay fills it)"
# Joins are id-only against the roster, so the demo cast can only join AFTER
# the alpha office is on the hub. A throwaway bootstrap seat does the admin
# provisioning: its first join seeds the hub from the bundled packs ("4101"
# is a shipped placeholder seat), the overlay lands via its shared layer, and
# the seat is discarded. Same mechanic the scenario suite's apply_entity uses.
BOOT="$DEMO/bootstrap"
ABDULLAH="$DEMO/abdullah"
SALEM="$DEMO/salem"
mkdir -p "$BOOT" "$ABDULLAH" "$SALEM"
run_as "$BOOT" employee create --join "$JOIN" --employee 4101 >/dev/null
while IFS= read -r -d '' f; do
	rel="${f#"$OFFICE"/}"
	[ "$rel" = "delete.list" ] && continue
	mkdir -p "$BOOT/.open-dmo/$(dirname "$rel")"
	cp "$f" "$BOOT/.open-dmo/$rel"
done < <(find "$OFFICE" -type f -print0)
if [ -f "$OFFICE/delete.list" ]; then
	while IFS= read -r rel; do
		case "$rel" in "" | \#*) continue ;; esac
		rm -f "$BOOT/.open-dmo/$rel"
	done <"$OFFICE/delete.list"
fi
run_as "$BOOT" office sync --shared >/dev/null
echo "    office filled (8 employees, 5 departments) and pushed to the hub"

echo "==> 3. Abdullah (data-management manager) and Salem (data-governance manager) join"
run_as "$ABDULLAH" employee create --join "$JOIN" --employee abdullah >/dev/null
run_as "$SALEM" employee create --join "$JOIN" --employee salem >/dev/null
run_as "$SALEM" office sync >/dev/null

echo "==> 4. Salem's governance agent drafts the Data Governance Policy ($MODEL)"
HOME="$SALEM" OPENDMO_MODE=act OPENDMO_AUTO_APPROVE=1 node "$CLI" employee ask salem.data-governance.data-governance-manager \
	"Draft our Data Governance Policy now. Steps: (1) filesystem.read templates/governance-policy.md and entity.md; (2) kb.lookup OPEN-DMO-GOV-002 and OPEN-DMO-GOV-004 for citations; (3) filesystem.write the COMPLETED policy markdown (every template section, canonical + framework IDs cited inline, entity placeholders kept where entity.md is unfilled) to output/governance-policy/v1.md. Then confirm the path you wrote." \
	--model "$MODEL" </dev/null

POLICY="$SALEM/.open-dmo/output/governance-policy/v1.md"
test -f "$POLICY" || { echo "FAIL: policy not written"; exit 1; }
grep -q "OPEN-DMO" "$POLICY" || { echo "FAIL: no canonical citations in the policy"; exit 1; }
echo "    policy drafted with citations: $POLICY"

echo "==> 5. Salem signs it (human sign-off) and syncs"
run_as "$SALEM" employee sign governance-policy >/dev/null
# /sign may preserve the model's frontmatter as a new human version, so assert
# on the deliverable dir, not a pinned vN.md.
grep -rq "status: signed" "$SALEM/.open-dmo/output/governance-policy" || { echo "FAIL: not signed"; exit 1; }
run_as "$SALEM" office sync >/dev/null
echo "    signed and synced"

echo "==> 6. Cross-employee: Abdullah opens a review task and hands it to Salem (Board handoff)"
run_as "$ABDULLAH" office sync >/dev/null
src="$(run_as "$ABDULLAH" task add --title "PDPL review of the Q3 sharing plan" \
	--employee abdullah --department data-management --capability data-management-manager |
	sed -n 's/^Created \([^ ]*\) .*/\1/p')"
[ -n "$src" ] || { echo "FAIL: could not create the source task"; exit 1; }
run_as "$ABDULLAH" task handoff "$src" --employee salem --department data-governance --capability data-governance-manager >/dev/null
run_as "$ABDULLAH" office sync >/dev/null
echo "    handoff opened ($src → governance)"

echo "==> 7. Salem receives it on the Board and drives it through the manager gate"
run_as "$SALEM" office sync >/dev/null
board="$(run_as "$SALEM" board show)"
new="$(echo "$board" | sed -n 's/.*PDPL review of the Q3 sharing plan (\([^,]*\),.*/\1/p' | head -1)"
[ -n "$new" ] || { echo "FAIL: handoff task not on salem's board"; exit 1; }
run_as "$SALEM" task move "$new" --to assigned --employee salem >/dev/null
run_as "$SALEM" task move "$new" --to in-progress >/dev/null
run_as "$SALEM" task move "$new" --to review >/dev/null
run_as "$SALEM" task move "$new" --to done >/dev/null
run_as "$SALEM" board show | grep -qF "done (1)" || { echo "FAIL: salem could not approve the handoff task"; exit 1; }
run_as "$SALEM" office sync >/dev/null
echo "    salem drove the handoff to done ($new) through the manager gate"

echo "==> 8. The handoff is linked both ways on the audit trail"
run_as "$ABDULLAH" office sync >/dev/null
grep -rqF "handoff-to:$new" "$ABDULLAH/.open-dmo/tasks" || { echo "FAIL: source task not linked to the handoff"; exit 1; }

echo ""
echo "✔ Demo complete."
echo "  Signed policy:   $POLICY"
echo "  Board + tasks:   $SALEM/.open-dmo/tasks/"
echo "  Activity log:    $ABDULLAH/.open-dmo/activity/"
echo "  Hub:             $HUB"
