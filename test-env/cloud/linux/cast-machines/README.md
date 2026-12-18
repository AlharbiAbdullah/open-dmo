# Layer 3 — cast machines (the office goes live)

One GCP VM per shipped seat, each joined to the L1 hub as that employee.
After this layer the office is not just data on the hub — it is staffed with
running machines, ready for the day-to-day work of Layer 4
(`../office-scenarios`).

This layer is **machines only**. The office data — 13 departments, 91
employees (`4101`–`4191`), their agents and assets — already ships with
Layer 1; there is nothing to apply, append, or reset here. The roster and
every display name are parsed straight from the shipped office
(`../hub-installation/office/departments/*/employees.yaml`), so there is no
cast list to keep in sync: edit the office, and the machines follow.

## Run it

```bash
# hub must be up first: ../hub-installation/provision.sh
./provision-cast.sh                    # every shipped seat: 91 VMs across 12 regions
./provision-cast.sh 4105 4106 4136     # or just the seats a scenario needs
./down.sh                              # delete the machines (office data untouched)
```

Most Layer 4 scenarios name two to four seats — provisioning just those is
the cheap, usual path. `provision-cast.sh` is idempotent: a machine that
already exists is skipped, and the join is retried through VM settling, so
rerunning with a bigger seat list only adds the missing machines.

Each machine gets a real employee experience: Ubuntu VM, install from the
hub's payload, `opendmo employee create --join` as its seat (name and employee id land
in `me.md`). State lives in `/root`; the Layer 4 adapter reaches it over ssh
with the control key in `.keys/`.

## Regions and cost

Each region caps external IPs at 8, so the roster is spread across twelve
regions by seat number — the bucket is derived from the id, so a seat always
lands in the same region no matter which subset runs:

| Seats | Region |
|---|---|
| 4101–4106 | us-east5 (shared with the hub and the L2 user machine — exactly 8 IPs) |
| 4107–4114 | us-east1 |
| 4115–4122 | us-west1 |
| 4123–4130 | us-south1 |
| 4131–4138 | us-east4 |
| 4139–4146 | us-west2 |
| 4147–4154 | us-west3 |
| 4155–4162 | us-west4 |
| 4163–4170 | europe-west4 (moved off us-east5 — the hub's region budget is spoken for) |
| 4171–4178 | northamerica-northeast1 |
| 4179–4186 | northamerica-northeast2 |
| 4187–4191 | europe-west1 |

All regions share the global default VPC, so every machine reaches the hub's
private ip for the install payload. Two quota walls to know: per-region
external IPs cap at 8 (this table exists because of it), and the project-wide
`CPUS_ALL_REGIONS` quota caps TOTAL simultaneous instances — at the default 32
you cannot run all 91 seats at once; rotate the fleet in waves per scenario
part (`provision-cast.sh <seats...>` is idempotent, recycled seats re-join
clean), or raise the quota in the console first. Cost: 91 e2-micro is roughly
$640/month if left running, but billing is by the second — a full-office test
session is a couple of dollars, and a two-seat scenario walk is cents.
`./down.sh` deletes every machine carrying the `opendmo=lvl4cast` label, in
every region.

## Layout history

Until 2026-07 this layer was `dummy-data/`: an additive test cast (extra
employees and their agents) applied onto the hub plus the machines to run
it. The office remodel gave Layer 1 a full 91-seat shipped office, so the
data half became redundant and was removed — the layer now only stands up
machines for the seats the office already has.
