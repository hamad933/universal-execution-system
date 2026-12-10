"""Check the existing manual-only workflow operating mode, not job internals."""
from pathlib import Path
import re
import unittest


WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"


def manual_only(text: str) -> bool:
    # UES uses the canonical block spelling below. Reject ambiguous/inline or
    # duplicate trigger declarations rather than interpreting general YAML.
    lines = text.splitlines()
    declarations = [i for i, line in enumerate(lines)
                    if re.match(r"^(?:on|['\"]on['\"])[ \t]*:", line)]
    if len(declarations) != 1:
        return False
    start = declarations[0]
    if lines[start].strip() != "on:":
        return False
    events = []
    for line in lines[start + 1:]:
        if not line.strip() or line.lstrip().startswith("#"):
            continue
        if not line[0].isspace():
            break
        if line.startswith("  ") and not line.startswith("   "):
            events.append(line.strip())
        elif not line.startswith("    "):
            return False
        elif not events:
            return False
    return events == ["workflow_dispatch:"]


class ManualWorkflowTriggerTests(unittest.TestCase):
    def test_every_workflow_definition_is_manual_only(self):
        paths = sorted([*WORKFLOWS.glob("*.yml"), *WORKFLOWS.glob("*.yaml")])
        self.assertTrue(paths, "workflow definitions not found")
        for path in paths:
            with self.subTest(workflow=path.name):
                self.assertTrue(manual_only(path.read_text(encoding="utf-8")),
                                "expected only explicit workflow_dispatch")

    def test_accepts_nested_manual_inputs(self):
        self.assertTrue(manual_only("name: Test\non:\n  workflow_dispatch:\n    inputs:\n      project:\n        required: true\njobs:\n  run:\n"))

    def test_rejects_automatic_or_ambiguous_events(self):
        prefix = "on:\n  workflow_dispatch:\n"
        for event in ("push", "pull_request", "pull_request_target", "schedule",
                      "repository_dispatch", "issue_comment", "workflow_run", "workflow_call"):
            with self.subTest(event=event):
                self.assertFalse(manual_only(prefix + f"  {event}:\n"))
        for text in ("on: [workflow_dispatch, push]", "on: push", "'on': push",
                     prefix + "on: push\n", "on:\n  schedule:\n", "on:\n"):
            with self.subTest(text=text):
                self.assertFalse(manual_only(text))


if __name__ == "__main__":
    unittest.main()
