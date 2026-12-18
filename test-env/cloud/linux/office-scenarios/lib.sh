#!/usr/bin/env bash
# Shared scenario library. Source, don't execute.
#
# The scenarios are the SAME test story for every environment: they are
# written only against the primitives below, and the OPENDMO_TEST_ENV
# adapter (adapters/linux.sh) implements them for its
# machines. Adapter contract:
#
#   employees_list                  the suite's cast seats, in order (four
#                                   seats of the 91-seat shipped office)
#   x <who> <opendmo args...>       run an opendmo command as that seat
#   x_act <who> <agent-id> <prompt> `opendmo employee ask <agent-id>` in act mode
#                                   (auto-approve, the office's model). The
#                                   agent id comes from the department's
#                                   agents.yaml (e.g. 1200-GOVR-4105).
#   state_has_file <who> <rel>      file exists under the employee state
#                                   dir (~/.open-dmo/<rel>)
#   state_grep <who> <literal> <rel>  literal string found in file/dir
#                                   under the state dir
#   state_write <who> <rel>         write stdin to a file under the state
#                                   dir (entity overlays)
#   state_rm <who> <rel>            remove a file under the state dir
#   llm_reachable                   the office LLM answers from an
#                                   employee machine
#
# All paths are forward-slash relative to ~/.open-dmo; the Windows adapter
# translates. All state_grep patterns are LITERAL strings, never regexes.
set -euo pipefail

SCENARIO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TEST_ENV_ROOT="$(cd "$SCENARIO_DIR/.." && pwd)"

OPENDMO_TEST_ENV="${OPENDMO_TEST_ENV:-local}"
ADAPTER="$SCENARIO_DIR/adapters/$OPENDMO_TEST_ENV.sh"
if [ ! -f "$ADAPTER" ]; then
	echo "unknown OPENDMO_TEST_ENV '$OPENDMO_TEST_ENV' (expected: local, linux, win)" >&2
	exit 1
fi
# shellcheck source=/dev/null
source "$ADAPTER"

pass() { echo "  ✔ $*"; }
fail() {
	echo "  ✘ $*" >&2
	exit 1
}

wait_ready() {
	echo "waiting for all employees to be joined ($OPENDMO_TEST_ENV)..."
	for who in $(employees_list); do
		for _ in $(seq 1 60); do
			if state_has_file "$who" me.md 2>/dev/null; then
				continue 2
			fi
			sleep 2
		done
		fail "$who never initialized (is the $OPENDMO_TEST_ENV office up, with the cast seats joined?)"
	done
}

# Apply an entity overlay (test-env/entities/<name>) through <who>'s synced
# layer and push it office-wide: copy the overlay files, remove delete.list
# paths, `opendmo office sync --shared`. This is the whole mechanism — entities are
# plain overlay dirs, no scripts of their own.
apply_entity() {
	local name="$1" who="$2"
	local dir="$TEST_ENV_ROOT/entities/$name"
	[ -d "$dir" ] || fail "no entity overlay at $dir"
	echo "applying entity '$name' via $who..."
	local f rel
	# fd 3, not stdin: the adapter's `x`/`state_*` run docker-exec / ssh /
	# gcloud, all of which DRAIN stdin — reading the file list on fd 0 would
	# let the first exec eat the rest of the list. state_write already
	# redirects its own stdin from the file, so the write loop is safe either
	# way; the delete loop's state_rm has no redirect, so it MUST use fd 3.
	while IFS= read -r -d '' -u 3 f; do
		rel="${f#"$dir"/}"
		[ "$rel" = "delete.list" ] && continue
		state_write "$who" "$rel" <"$f"
	done 3< <(find "$dir" -type f -print0)
	if [ -f "$dir/delete.list" ]; then
		while IFS= read -r -u 3 rel; do
			case "$rel" in "" | \#*) continue ;; esac
			state_rm "$who" "$rel"
		done 3<"$dir/delete.list"
	fi
	x "$who" office sync --shared >/dev/null
	# Everyone else pulls the new office reality.
	for other in $(employees_list); do
		[ "$other" = "$who" ] || x "$other" office sync >/dev/null
	done
	pass "entity '$name' applied and synced office-wide"
}
