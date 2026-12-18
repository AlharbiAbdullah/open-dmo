#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.12"
# ///
"""open-dmo's README diagrams: architecture (the solution) and tech stack (where each
tool lives), on one layout. Run it to regenerate both .excalidraw.svg files here.
The drawing kit is not part of this repository; RAI_DIAGRAM_KIT points at it.
"""

import os
import sys
from collections.abc import Callable
from pathlib import Path

KIT = Path(os.environ["RAI_DIAGRAM_KIT"])
sys.path.insert(0, str(KIT))
from lib import MUTED, VIOLET, Scene, render  # ty: ignore[unresolved-import]

HERE = Path(__file__).parent
PI = "url:https://pi.dev/logo.svg"
# zone: (x, y, w, h, title)
Z = {
    "hub": (40, 150, 380, 320, "KNOWLEDGE HUB"),
    "employee": (560, 150, 580, 320, "EMPLOYEE MACHINE"),
    "llm": (1320, 150, 300, 320, "LLM ENDPOINT"),
    "packs": (40, 580, 380, 150, "PACKS"),
    "ci": (0, 860, 1180, 190, "CI/CD"),
}
MID = 310


def frame(s: Scene, header: Callable[[Scene], None]) -> None:
    """Zones, the project box and the labelled arrows: the same in both diagrams."""
    s.zone(0, 0, 1180, 790, None, dotted=True)
    header(s)
    for x, y, w, h, title in Z.values():
        s.zone(x, y, w, h, title)
    s.arrow([(422, MID - 40), (558, MID - 40)], label="pull\nshared layer",
            at=(420, MID - 100, 140))
    s.arrow([(558, MID + 40), (422, MID + 40)], label="push\nwork, activity",
            at=(420, MID + 50, 140))
    s.arrow([(1142, MID), (1318, MID)], label="prompt\nthe model", at=(1185, MID - 60, 130))
    s.arrow([(230, 578), (230, 472)], color=VIOLET, dashed=True,
            label="compose\nthe hub", at=(240, 500, 170))
    s.arrow([(100, 858), (100, 792)], color=MUTED, dashed=True,
            label="check\nthe project", at=(110, 802, 130))


def row(
    s: Scene, zone: str, items: list[tuple[str, str]], top: int | None = None
) -> None:
    """Logos with names, spread evenly across a zone."""
    x, y, w, _, _ = Z[zone]
    slot = w / len(items)
    top = y + 107 if top is None else top
    for j, (key, name) in enumerate(items):
        s.tool(x + slot * j + slot / 2, top, key, name, w=slot)


def tech_stack() -> None:
    s = Scene()

    def header(s: Scene) -> None:
        s.tool(76, 14, "si:nodedotjs", "Node.js", w=110)
        s.tool(186, 14, "si:npm", "npm", w=110)

    frame(s, header)
    row(s, "hub", [("si:git", "Git")])
    row(s, "employee", [(PI, "pi"), ("si:bun", "Bun"), ("si:electron", "Electron"),
                        ("si:react", "React")])
    row(s, "llm", [("si:vllm", "vLLM"), ("si:ollama", "Ollama")])
    row(s, "packs", [("si:markdown", "Markdown")], top=620)
    row(s, "ci", [("si:githubactions", "GitHub Actions"), ("si:biome", "Biome"),
                  ("si:typescript", "TypeScript"), ("si:vitest", "Vitest")], top=910)
    s.save("tech-stack")


def architecture() -> None:
    s = Scene()

    frame(s, lambda s: None)

    def column(
        x: int, w: int, labels: list[str], top: int, h: int = 48, gap: int = 12
    ) -> None:
        for label in labels:
            s.part(x, top, w, h, label)
            top += h + gap

    hx, _, hw, _, _ = Z["hub"]
    column(hx + 20, hw - 40, ["office structure", "knowledge base", "tasks and activity",
                              "deliverables"], top=215)
    ex, _, ew, _, _ = Z["employee"]
    half = (ew - 40 - 14) // 2
    column(ex + 20, half, ["terminal UI, CLI", "Board, workflows", "sandboxed tools",
                           "shared layer"], top=215)
    column(ex + 20 + half + 14, half, ["desktop app", "approval gates", "agent loop",
                                       "personal layer"], top=215)
    lx, _, lw, _, _ = Z["llm"]
    column(lx + 20, lw - 40, ["local model", "OpenAI-compatible API"], top=255, h=52, gap=14)
    px, py, pw, _, _ = Z["packs"]
    pack = (pw - 40 - 14) // 2
    s.part(px + 20, py + 58, pack, 64, "frameworks,\ncapabilities")
    s.part(px + 20 + pack + 14, py + 58, pack, 64, "templates,\nworkflows")
    cx, cy, cw, _, _ = Z["ci"]
    checks = ["build", "lint, types", "pinned deps", "tests, Linux\nand Windows",
              "release binary\non each tag"]
    slot = (cw - 40) / len(checks)
    for j, label in enumerate(checks):
        s.part(cx + 20 + slot * j + 8, cy + 70, slot - 16, 64, label)
    s.save("architecture")


tech_stack()
architecture()
render(HERE, "architecture", "tech-stack")
