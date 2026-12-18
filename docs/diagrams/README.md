# open-dmo Diagrams

The plate set: 12 SVG figures in one visual language. SVG renders inline in any
markdown previewer (GitHub, Obsidian, VSCode) with no export step.

Redrawn end-to-end on 2026-07-11 to the shipped Board model
(`employee + capability + department = agent`).

| # | File | Plate |
|---|------|-------|
| 01 | `01-framework-landscape.svg` | THE LOAD — seven frameworks, 300+ specifications, one entity's DMO in the middle |
| 02 | `02-agent-org-chart.svg` | THE OFFICE MODEL — the equation, one department expanded (employees / agents / assets), the capability shelf, the Board |
| 03 | `03-pairing.svg` | PAIRING — one person, several hats; me.md, `/switch`, the house rules |
| 04 | `04-hierarchy.svg` | AUTHORITY — member / lead / manager on the humans; escalation derived by walking reports_to |
| 05 | `05-architecture.svg` | ARCHITECTURE — personal laptop, knowledge hub (git), LLM endpoint; all inside the entity |
| 06 | `06-agent-loop.svg` | THE LOOP — prompt → fresh context → model → sandboxed tools → logged reply; no daemon |
| 07 | `07-user-journey.svg` | ZERO TO OFFICE — hub create, employee create + doctor, work |
| 09 | `09-activity-log.svg` | AWARENESS — writers → per-user JSONL + index → readers; what does NOT exist |
| 10 | `10-modes-tiers.svg` | MODES & TIERS — /ask vs /act, Guarded / Balanced / Autonomous, the hard rule |
| 11 | `11-cross-role-flow.svg` | THE HANDOFF — cross-department work as a new linked task, human-stamped close |
| 13 | `13-cross-map.svg` | THE CROSS-MAP — framework ids → one canonical entry → entity rulings → the citation line |
| 14 | `14-board.svg` | THE BOARD — the task state machine verbatim from task.yaml; backlog = ownerless task |

## The plate language

Every figure is a numbered plate sharing one system, derived from the
brand (ink on paper, terminal-native, system mono):

- **Canvas** warm paper `#faf9f6`; ink `#1c1a16`; hairlines `#dcd8cd`.
- **Header** the real brand mark + `open-dmo` wordmark left, `FIG NN ·
  TITLE` right, hairline rule under. **Footer** hairline rule, the
  mark's fall-lines motif bottom-left, one-line caption bottom-right.
- **Type** everything mono (`SFMono-Regular, Cascadia Mono, JetBrains
  Mono, Consolas, DejaVu Sans Mono`). Titles 30px bold, body 12px.
- **Cards** white, 1.5px hairline stroke, 12px radius, with a 4px
  accent bar on the left edge instead of colored fills.
- **Accents, strictly semantic** (matches the TUI welcome panel):
  blue `#2563eb` human/personal · green `#189a52` agent/capability ·
  amber `#d97706` office/hub/Board · violet `#7c3aed` LLM ·
  red `#dc2626` hard safety only · solid ink cards for emphatic blocks.
- **Terminal snippets** dark cards `#23211c` with `#e8e5dc` text.
- **Arrows** ink 2px with small triangular heads; dashed for git and
  network hops.

When adding a plate: copy the header/footer scaffolding from any
existing file, keep the margins (48px outer, 24px gutters), pick the
next number, and add a row here.

## Export to PNG

Open the SVG in a browser and screenshot, or:
`google-chrome --headless --screenshot=out.png --window-size=1200,<h> file://<path>.svg`
(Inkscape / Figma also open the files directly.)
