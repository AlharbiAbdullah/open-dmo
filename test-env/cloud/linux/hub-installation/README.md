# Layer 1 — hub installation (pure open-dmo, no dummy data)

One GCP VM: the office knowledge hub, and nothing else. No employee machines,
no test cast. This is "install open-dmo" reduced to its core: a hub that ships
with an editable office an admin turns into their own.

```
        ┌───────────────────────────────┐
        │  opendmo-hub (1 e2-micro)     │
        │  • ~/opendmo-hub/office       │  <- checked-out git repo, browsable
        │  • ~/opendmo-hub/office-join.yaml
        │  • payload server :8930       │
        └───────────────────────────────┘
```

Everything the hub is lives under ONE folder, `~/opendmo-hub/`: the office
repo (a normal git repo WITH a working tree — `ls` it, edit it, run doctor on
it), the join file, and (because this harness runs `--shared-key`) the shared
office key. The repo accepts employee pushes while its tree is clean
(`receive.denyCurrentBranch=updateInstead`); an admin mid-edit blocks pushes
until they commit.

## What ships in the hub

The base pack (40 capabilities, 94 expertise notes, the Board task workflow
plus 11 domain skeletons, admin) plus the shipped office in
[`office/`](office/): the full 13-unit DMO structure under the CDO —

```
CDO Office / Data Strategy & Performance
Data Governance & NDMO Compliance      Data Catalog, Metadata & Lineage
Data Quality Management                Data Architecture & Modeling
Master & Reference Data Management     Data Classification & Protection
Personal Data Protection / Privacy     Data Sharing & Interoperability
Open Data & Freedom of Information     BI, Analytics & Data Value
Data Engineering & Data Platform       Federated Data Governance Network
```

One department per unit — full-name folder ids (e.g.
`data-catalog-metadata-lineage`) — and each department rosters its own
people in its employees.yaml (91 seats with generic Saudi placeholder
names, emails, authority, and reports_to — per department: one manager,
one lead, one senior, two mids, two juniors, wired junior -> senior ->
lead -> manager). The org chart lives on the humans: exactly one manager
per department, escalation derived from the managers' reports_to. The CDO is the manager of the CDO Office (the root);
every unit manager reports to the DMO Director. Each department also ships
an assets.yaml — what it owns (systems, dashboards, workflows), one owner
per asset.
Workflows and Board tasks are NOT part of the seed — the pack ships the task
workflow plus the domain skeletons, and a real office adopts what it needs.

It is pre-filled on purpose: an admin opens the YAMLs and edits real people
in, rather than facing a blank file. Every file carries editing notes.

## Authentication

`opendmo hub create` has two modes. Default: the join file carries NO
credential — employees reach the hub over the git/ssh access IT already
provisioned, and open-dmo stays out of the auth business. `--shared-key`: one
shared office key is generated, embedded in the join file, and authorized
GIT-ONLY (a `git-shell` forced command — it can push and pull, an interactive
ssh with it is refused). This harness uses `--shared-key` so the L2-L4 layers
can join with nothing but the join file.

## How it gets seeded

`opendmo hub create` installs the base pack into the office repo itself (the
binary is on the hub machine, so there is no waiting for the first employee to join).
`provision.sh` then overlays the shipped 13-department office and pushes. The
hub is usable the moment it is up.

## Run it

```bash
echo 'MODEL_API_KEY=<your key>' > .env    # the office LLM key
./provision.sh                # ~4-6 min: 1 VM, hub + shipped office
./status.sh                   # instance, payload, seeded office, departments
./down.sh                     # delete the VM (stops billing)
```

Cost: 1 e2-micro ~ $7/month, billed by the second.

One operational sharp edge: the VM's EXTERNAL IP is ephemeral — a stop/start
mints a new one, and every joined machine's git origin (plus the local
`.build/office-join.yaml` this harness hands to joiners) carries the old
address. Seats on the shared VPC keep working via the private IP; anything
joined through the external IP breaks until repointed
(`git remote set-url origin opendmo@<NEW_IP>:opendmo-hub/office` per seat).
For a hub that must survive restarts, reserve a static external IP, or hand
out join files that carry the private address.

## Edit the office (what an admin does)

```bash
ssh -i .keys/control_ed25519 opendmo@<HUB_IP>
cd ~/opendmo-hub/office       # the office IS right here — no clone dance
$EDITOR departments/*/employees.yaml
opendmo hub doctor .     # every id must resolve
git add -A && git commit -m "office: our people"
```

Add or remove people in a department's `employees.yaml`, wire them into its
`agents.yaml`, record what it owns in `assets.yaml`, and
`opendmo hub doctor .` tells you if anything dangles.
Employees pick the change up on their next sync.

## Next layer

`../user-installation` stands up a machine and joins **this** hub by hand, so
you can feel the end-user experience. `../cast-machines` automates that per
shipped seat — one VM per employee you want live — and `../office-scenarios`
is the work that then flows through them. Both run on this hub's data as-is.
