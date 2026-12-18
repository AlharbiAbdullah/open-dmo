# The demo walkthrough — the office, live

A performance script. The seed (`seed-story.sh`) left the office mid-week;
you walk in as **Osama Al-Turki `4157`**, senior data modeler, and do a
morning's work in front of the audience. Every beat is one ordinary `opendmo`
command, and every beat proves a rule of the office.

Task ids are minted at seed time (`<YYYYMMDD>-<actor>-<n>`), so this script
names tasks by title; `opendmo task list` on any seat maps titles to the real
ids in front of you.

The story so far: the architecture department is onboarding the Ministry of
Labor HR extract. The source schema assessment is **done**. The integration
standards mapping is in **review**. The conceptual data model is **in
progress** on your desk, the platform-standards mapping is **assigned** to
you, a decision log sits ownerless on the department **backlog**, and
governance holds a linked classification **sign-off**.

## Before the audience arrives

```bash
./status.sh        # hub up, five seats joined, the Board populated
```

Do not stop/start the hub VM mid-demo — its external IP is ephemeral and
every seat's git origin carries it (the L1 README has the sharp-edge note).

## Beat 1 — walk in and look at the wall

```bash
./ssh.sh                 # Osama Al-Turki, senior data modeler
opendmo board show
```

The Board opens on your desk: the conceptual model in progress and the
schema mapping assigned under **own**, the decision log waiting in the
department **backlog**, and the **workload** panel showing you at 2 while
the rest of the department has capacity. Then widen to the whole week:

```bash
opendmo task list        # the whole office: done, review, and the ids behind the titles
opendmo office show      # who this office is
opendmo employee agents  # the agents paired to THIS seat
```

Or skip the verbs. Open the paired-agent session and ask in plain language;
the agent reads the same live state and answers:

```bash
opendmo                  # the paired-agent session (Ctrl+D to leave)
```

```text
> show me the board
> what's waiting on a human?
> who is in this office?
```

This is the modern way in — nobody types `board show` when they can ask. The
agent reads the office for you, and in this write-enabled session it can move
work through the pipeline for you too, always within your authority. The one
line it will not cross is a human approval — `review -> done` (beat 5). Leave
the session with Ctrl+D to run the rest as commands.

Point at the done row — that task was created, assigned, worked, and
human-approved before you walked in, and the audit trail proves it (beat 8).
Point at the review row — the junior's standards mapping waiting on a human
stamp; you will give it in beat 6.

## Beat 2 — take work from the backlog

The decision-log task has no owner: it is the department's backlog. Any
member of the owning department can take it — taking it yourself needs no
one's permission (handing it to someone else would need lead+).

```bash
opendmo task move <decision-log-id> --to assigned
opendmo office sync
```

A move is local until sync carries it; the sync is the moment the office
learns.

## Beat 3 — start the morning's assignment

The platform-standards mapping arrived from the architecture manager, high
priority, due in two days. Only the assignee can start their own task.

```bash
opendmo task move <schema-mapping-id> --to in-progress
```

## Beat 4 — put your agent to work

The conceptual model is already in progress on your desk. You do not draft
it by hand: you are paired with an agent that holds the data-modeler
capability, and it works through your seat, with your attribution.

```bash
opendmo employee ask 1500-ARCH-4157 "Draft the conceptual data model for the MoL HR extract: entities, key attributes, and relationships. Short outline, nothing else."
```

This is the pairing thesis in one command: the human owns the task, the
agent does the labor, the office records both.

## Beat 5 — submit, then hit the wall (on purpose)

```bash
opendmo task move <conceptual-model-id> --to review
opendmo task move <conceptual-model-id> --to done
```

The second command **refuses**, and the refusal names the rule: review to
done is a human lead+ stamp, and you are a member reviewing your own work.
Authority is data on the employee, not vibes. Ask the agent to do it for you
instead — `opendmo`, then "mark the conceptual model done" — and it refuses
the same way, names the rule, and hands you the command to run yourself. The
wall is the office, not the interface. Sync so the review lands office-wide:

```bash
opendmo office sync
```

## Beat 6 — the manager approves (second terminal)

```bash
./ssh.sh 4114            # Nasser Al-Amri, architecture manager
opendmo office sync
opendmo board pending    # everything waiting on a human stamp
opendmo task move <standards-mapping-id> --to done
opendmo task move <conceptual-model-id> --to done
opendmo office sync
```

Same office, different authority: the exact command that refused on the
senior's machine succeeds on the manager's. `human: true` transitions can
never be stamped by an agent tool — only a person at a keyboard did this.

## Beat 7 — governance holds its own thread

```bash
./ssh.sh 4105            # Khalid Al-Qahtani, governance manager
opendmo office sync
opendmo board show
```

The classification sign-off on his Board was minted by a **handoff** from
the standards-mapping task — cross-department work is a new linked task in
the target department, refs pointing both ways, never a task quietly
changing hands. He can drive it through its own workflow right here.

## Beat 8 — one office, one truth

Back on the first terminal (Osama):

```bash
opendmo office sync
opendmo board show       # your done column now counts the morning's work
opendmo task list        # the whole week closed out, every seat seeing the same truth
opendmo employee log     # the audit trail: every move, every mover, every stamp
```

Close on the log: creation, every transition, the human approver on every
gate — the office remembers everything, and nothing got there except through
the rules the audience just watched refuse and permit.

## Reset

The story is lived state on the hub; it cannot be un-lived. Fresh demo:

```bash
./down.sh --hub          # erase office + seats
./up.sh                  # rebuild and re-seed (~10-15 min)
```
