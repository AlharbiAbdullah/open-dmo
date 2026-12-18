#!/usr/bin/env bash
# Runs INSIDE an employee machine (multipass VM or cloud server): install
# opendmo the way a real employee would, then join the office from the join
# file. This file is the one place the Linux employee story is encoded — the
# cloud-linux env ships and runs it.
#
# Usage: join-employee.sh "<name>" "<employee-id>" [payload-base-url]
#   employee-id is a row in office/employees.yaml (e.g. abdullah); it becomes
#   `init --join --employee <id>`. joinOffice REQUIRES it (v2 clean break:
#   there are no roles, and the old --roles flag was silently ignored).
#   payload-base-url defaults to port 8930 on this machine's default gateway
#   (the multipass host). Hetzner passes the hub's URL explicitly.
set -euo pipefail

NAME="${1:?usage: join-employee.sh <name> <employee-id> [payload-url]}"
EMPLOYEE="${2:?usage: join-employee.sh <name> <employee-id> [payload-url]}"
GW="$(ip route | awk '/default/ {print $3; exit}')"
URL="${3:-http://$GW:8930}"

if [ ! -x "$HOME/.local/bin/opendmo" ]; then
	curl -fsSL "$URL/install.sh" | OPENDMO_INSTALL_URL="$URL" bash
fi

if [ ! -f "$HOME/.open-dmo/me.md" ]; then
	"$HOME/.local/bin/opendmo" employee create --join "$HOME/office-join.yaml" --name "$NAME" --employee "$EMPLOYEE"
fi
