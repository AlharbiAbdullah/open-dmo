# Layer 2 — user installation (the end-user experience)

One GCP VM that starts **blank** — no open-dmo installed — so you can live the
first-run flow a real employee goes through: one command that installs the
binary and joins the hub, then the welcome and the Board. Nothing else is
scripted away; that is the point.

Requires the hub from [`../hub-installation`](../hub-installation) to be up.
`provision.sh` reads that hub's join file and private address.

## Run it

```bash
./provision.sh    # stands up one blank VM, drops the join file on it, prints the steps
./down.sh         # delete the VM
```

`provision.sh` does NOT join for you. It prints the exact commands to run by
hand once you SSH in:

```bash
ssh -i .keys/control_ed25519 opendmo@<USER_IP>

# on the machine — install + join, one run:
curl -fsSL http://<HUB_PRIVATE>:8930/install.sh | OPENDMO_INSTALL_URL=http://<HUB_PRIVATE>:8930 \
  bash -s -- --join ~/office-join.yaml --employee 4191 --name "Hamzah Al-Juraid"
exec $SHELL -l
opendmo
```

To feel each stage separately instead, drop the `--join/--employee/--name`
flags and run `opendmo employee create --join ~/office-join.yaml` yourself — it
prompts for your name and seat.

State lives in the `opendmo` user's home (`~/.open-dmo`) — no `sudo`, because
you join as yourself, the way a real employee would. What lands where is
documented in [`docs/install.md`](../../../../docs/install.md) ("What installs
where").

## Pick a seat: what day 1 looks like

Seats are employee ids from the shipped office roster
(`departments/*/employees.yaml` on the hub) — `"4101"` through `"4191"`,
thirteen departments plus the empty `opendmo-administration`. Join as anyone;
`opendmo employee agents` shows the hats computed for that seat, and
`opendmo employee switch <agent-id>` pairs one.

A fresh office's Board is EMPTY — creation is open, so the first card is
yours to file:

```bash
opendmo task add --title "My first card" \
  --department federated-data-governance-network --capability data-steward
```

## The ten-minute loop worth walking

Join as `4191` (Hamzah, junior steward in the federated network), then:

```bash
opendmo employee doctor            # everything green before you start
opendmo task add --title "Steward coverage map" \
  --department federated-data-governance-network --capability data-steward
opendmo task move <id> --to assigned --employee 4191   # pickup: the department door
opendmo task move <id> --to in-progress                # start: yours to drive
opendmo board show --filter mine                       # your card, first on the screen
opendmo task move <id> --to review                     # submit
opendmo task move <id> --to done                       # REFUSED: approve is lead+, you hold member
opendmo office sync                                    # publish; a lead stamps it from their machine
```

That one loop touches the core model: employee + capability + department =
agent, the pickup door, human-gated approvals, an authority wall with a
teaching refusal, and sync as the only publish. If any step feels awkward
here, it is awkward for a real user.

One sharp edge to know: the Board lets any member of the owning department
pick a backlog task up, but ownership only RESOLVES when the new owner wears
the task's capability in that department (`opendmo employee doctor` flags it
otherwise). Assigning to someone without the hat lands with a loud hire-later
note, not a refusal — the assign warns, the act refuses.

## Why blank

The hub install (Layer 1) is the admin's job. This layer is the employee's, and
the value is feeling every step: the install one-liner, the join file handed
over like a credential, the first `opendmo` welcome, the first card filed into
an empty Board. Joining the same seat twice is accepted (a re-join), but a
machine already joined as one seat refuses to silently become another.
