# The open-dmo command guide

Two seats, two command sets. The **hub admin** stands the office up and owns
its shared content; **employees** join it and work. Installation details
(payload layout, offline installs, Windows) live in [install.md](install.md);
this guide is the commands each seat actually runs, in order.

One office = one hub server + one binary per machine + one OpenAI-compatible
LLM endpoint the office already runs.

---

## The hub admin

Everything below happens on the hub server, as the account that will own
`~/opendmo-hub/`.

### 1. Install the binary

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash
opendmo --version
```

### 2. Create the hub

Run it with the full flags in one shot, or run it bare and answer the
prompts — either way, set the API key: a hosted endpoint without one stands
up an office whose every model call fails with `Missing Authentication
header`. The interactive form asks for the key right after the model
(Enter = keyless, local endpoints only) and warns when an `https` endpoint
is left keyless.

```bash
opendmo hub create --shared-key \
  --entity "Data Management Office" \
  --endpoint https://openrouter.ai/api/v1 \
  --model deepseek/deepseek-v4-pro \
  --api-key sk-or-YOUR_OPENROUTER_KEY \
  --admin-id 1001 --admin-name "Your Name"
```

Public hosted providers require a key (keyless https gateways on an intranet
are the exception — the warning is safe to ignore there). Get an OpenRouter
key at [openrouter.ai/keys](https://openrouter.ai/keys) (it looks like
`sk-or-...`). The endpoint, model, and key land in **`system/llm.yaml`**
inside the office repo — committed, synced, the office's ONE LLM config
surface. Change the model or rotate the key later by editing that file (or
rerunning `hub create`); every employee picks it up on their next sync or
launch, no rejoin.

Prefer not to write the key into the office at all? Pass a reference:
`--api-key env://OPENROUTER_API_KEY`. The reference is what gets committed
and synced; each machine resolves it from its own environment at call time,
and the key itself never lands in any opendmo file.

| Endpoint | Model id example | Key |
| --- | --- | --- |
| `https://openrouter.ai/api/v1` | `deepseek/deepseek-v4-pro` | `--api-key sk-or-...` (required); stronger, tested on the sample offices |
| `https://openrouter.ai/api/v1` | `qwen/qwen3-235b-a22b-2507` | `--api-key sk-or-...` (required); cheap ($0.09/$0.10 per Mtok), calls tools reliably |
| `https://ollama.com/v1` | `deepseek-v4-pro:cloud` | `--api-key` minted at ollama.com/settings/keys (a signed-in local daemon is not enough) |
| `http://localhost:11434/v1` | `deepseek-v4-pro:cloud` | none — local Ollama daemon on the same network |

`--admin-id`/`--admin-name` seed your first hub admin without the interactive
prompt (repeat `hub create` or edit the roster to add more). The full flag
set: `--entity`, `--endpoint`, `--model`, `--api-key`, `--host`, `--dir`,
`--admin-id`, `--admin-name`, `--shared-key`, `--no-seed`.

If you leave off `--admin-id`, `hub create` prompts for your admins
interactively after the model and API key — enter each admin's employee id
and name (Enter finishes the list). Either way they are written into the
`opendmo-administration` department and committed.

This stands up everything in one folder:

- `~/opendmo-hub/office/` — the office repo, seeded from the bundled packs;
  `system/llm.yaml` inside it carries the office LLM config (committed, synced)
- `~/opendmo-hub/system/` — the hub's private files, NEVER synced to anyone:
  - `office-join.yaml` — the one file employees join with (bootstrap: hub
    url + optional shared key)
  - `office-key` / `office-key.pub` — with `--shared-key`: the git-only
    office keypair; the private key is embedded in the join file (treat that
    file like a credential)

Without `--shared-key`, the join file carries no credential and employees
reach the hub with their own ssh access to this machine.

Where things live, for manual configuration:

| What | File |
| --- | --- |
| Office-wide LLM (endpoint, model, key or `env://` ref) | `system/llm.yaml` on the hub — edit, commit |
| Your personal override (BYOK) | `~/.open-dmo/config.yaml` `llm:` block — a personal endpoint must bring its own key; a model-only override rides the office endpoint |
| The env var behind an `env://` ref | your shell profile (`export OPENROUTER_API_KEY=...`) |

Everything else (`agent/models.json`) is derived automatically at every
launch and sync — never hand-edit it.

### 3. Make the office yours

The seeded office ships FILLED: all 13 DMO departments with 91 placeholder
seats (generic names and emails, complete structure), plus the empty
`opendmo-administration` department your admins live in. `hub show` reads
"91 employees, 91 agents, 14 departments" on day one. Your setup TODO:

```bash
cd ~/opendmo-hub/office
# 1. departments/*/employees.yaml — replace placeholder people with your real
#    staff (names, emails, titles). Seats you don't have: delete the row and
#    its agents.yaml rows.
# 2. system/entity.md, knowledge-base/contacts.yaml, knowledge-base/domains.yaml,
#    system/policy.yaml — the FILL-ME entity-identity files.
opendmo hub doctor          # every id must resolve before you commit
git add -A && git commit -m "office: our people"
```

Hub admin is department membership, not rank: only people homed in
`opendmo-administration` (the 14th department, seeded at `hub create`) can
run `opendmo hub ...` commands — even the CDO is refused unless they also
hold an admin seat. Add or remove admins like any other roster edit:
`departments/opendmo-administration/employees.yaml`, commit.

### 4. Work here yourself

```bash
opendmo
```

On the hub machine, bare `opendmo` prints the status page and asks for your
employee id. Type your admin id and you are joined over the local filesystem
path (no key written, no ssh to yourself) and dropped into the normal TUI —
your name comes from the roster, nothing else to type. Only
`opendmo-administration` members can work on the hub box; everyone else joins
from their own machine. The join refuses a hub with uncommitted edits
(commit first). `opendmo employee create` does the same join from the shell.

### 5. Run the office

```bash
opendmo                      # unjoined: the admin status page. Joined: the TUI
opendmo hub show             # status page on demand: entity, join file, counts, doctor
opendmo hub employees        # the roster: id, name, title, authority, home department
opendmo hub board            # every task in the office, one line each
opendmo hub join-file        # where the join file is and what it carries (key never printed)
opendmo hub doctor           # content validation: every id must resolve
opendmo hub update-packs     # apply newer bundled pack content (diff shown first)
```

Once the admin roster is seeded and you are joined, these verbs require you
to be homed in `opendmo-administration`. A joined non-admin employee is
refused by name. The `<dir>` forms (`opendmo hub show <dir>`) inspect any
office checkout and stay ungated.

Editing shared content later (departments, capabilities, workflows, policy):

```bash
cd ~/opendmo-hub/office     # edit in place
opendmo hub doctor          # green before commit
git add -A && git commit    # pushes into the hub are refused mid-edit until you commit
```

### 6. Onboard employees

Send `~/opendmo-hub/system/office-join.yaml` to each employee (chat, scp, USB — it
is one small file). That is the entire onboarding artifact.

---

## The employee

Everything below happens on the employee's own machine.

### 1. Install the binary

```bash
curl -fsSL https://cdn.jsdelivr.net/npm/opendmo/install.sh | bash
opendmo --version
```

### 2. Join the office

Put the `office-join.yaml` your manager sent in the current directory, then:

```bash
opendmo employee create      # auto-finds ./office-join.yaml; asks only your employee id
opendmo employee doctor      # git, office, hub reachability, LLM, content currency
```

Your id must name your row in the office's `employees.yaml` — ask your
manager if you don't know it. The join syncs the office, looks you up, and
greets you with your roster name and home department; an id not in the
roster is refused (the admin adds you on the hub first, then you rejoin).
`--join <path>` points at a join file elsewhere; with no file at all, the
command falls back to manual prompts (hub remote + id).

### 3. Work

```bash
opendmo                      # the TUI: your paired agent, the Board, /ask and /act
```

Inside the TUI: `/board` (interactive kanban — arrows to move, enter for a
card's legal moves, `t` to take a backlog card), `/pending`, `/approvals`,
`/take`, `/assign`, `/move`, `/handoff`, `/review`, `/done`, `/sign`,
`/switch`, `/office`, and Shift+Tab to toggle /ask (read-only) vs /act.

The same surface from the shell:

```bash
opendmo board show                   # your Board (add --filter mine|upstream|downstream|blocked|approvals)
opendmo board pending                # everything waiting on YOU
opendmo task list                    # every task, one line each
opendmo task add --title "..." --department <id> --capability <id>   # no --employee = department backlog
opendmo task move <id> --to <state>
opendmo task handoff <id> --employee <id> --department <id> --capability <id>
opendmo office show                  # office structure: departments, managers, members, assets
opendmo office sync                  # share your work: commit, pull the office's, push
opendmo employee switch [<agent-id>] # show or set your paired agent
opendmo employee agents              # the agents computed for you
opendmo employee ask <agent> "..."   # headless one-shot with a paired agent
opendmo employee sign <deliverable>  # sign the current version of a deliverable
opendmo employee log <action>        # append an activity entry
```

### The rhythm

1. `opendmo board pending` — what waits on you
2. Work it in the TUI with your paired agent
3. `opendmo office sync` — share it with the office

---

## Quick reference

| | Hub admin | Employee |
| --- | --- | --- |
| Setup | `hub create --shared-key` | `employee create` |
| Health | `hub doctor` | `employee doctor` |
| Status | `hub show` | `board show` / `board pending` |
| People | `hub employees` | `employee agents` |
| All work | `hub board` | `task list` |
| Share changes | edit + `git commit` in `~/opendmo-hub/office` | `office sync` |
| Content updates | `hub update-packs` | arrives via `office sync` |
