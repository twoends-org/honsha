import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { type Project, projectAt, sharedStateFolder } from "../../base/project.ts";
import { isolateGit, joinedProject } from "../../base/testing.ts";
import { leftOpen } from "./left-open.ts";
import { reviewRecord, type Round } from "./report.ts";

isolateGit();

const KEPT = "review/0007-add-login/security-reviewer-report.md";

function recordOf(reports: Round["reports"], anyoneReads = false): string[] {
  const round: Round = {
    round: 1,
    head: "b".repeat(40),
    base: "a".repeat(40),
    asked: "0",
    reviewers: ["reviewer", "security-reviewer"],
    reports,
    checks: { problem: null, said: [] },
  };
  const held = {
    because: "anyone can read this repository (`public` in `honsha.json`)",
    agents: ["security-reviewer"],
  };
  return reviewRecord("0007-add-login", [round], [], anyoneReads ? held : null);
}

const REPORTS: Round["reports"] = {
  reviewer:
    "pass bbbbbbb\n\n## Findings\n\n1. [low] a.ts:1 — a name\n   that says little\n2. [low] b.ts:2 — another\n\n## Weak points\n\nThe pack names no scan.\n",
  "security-reviewer": "pass bbbbbbb\n\n## Findings\n\nnone\n\n## Weak points\n\n- read.ts:3 — no bound on the input\n",
};

const NONE = { findings: [], held: null };
const bare = (): Project => projectAt(joinedProject());

test("what the last round left open is read from what the review writes, with its reviewer and its part", () => {
  assert.deepEqual(leftOpen(bare(), recordOf(REPORTS)), {
    findings: [
      "reviewer, findings: 1. [low] a.ts:1 — a name\n   that says little",
      "reviewer, findings: 2. [low] b.ts:2 — another",
      "reviewer, weak points: The pack names no scan.",
      "security-reviewer, weak points: read.ts:3 — no bound on the input",
    ],
    held: null,
  });
});

test("where the record says that a security reviewer's text is not written there, it names the kept report that is here", () => {
  const project = bare();
  const { findings, held } = leftOpen(project, recordOf(REPORTS, true));
  assert.deepEqual(held, []);
  assert.equal(findings.length, 3);
  assert.ok(findings.every((finding) => finding.startsWith("reviewer, ")));
  const kept = join(sharedStateFolder(project.root), KEPT);
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, "pass\n");
  assert.deepEqual(leftOpen(project, recordOf(REPORTS, true)).held, [kept.replaceAll("\\", "/")]);
});

test("where the record says that a reviewer saw something of the security, it names the kept report that is here", () => {
  const project = bare();
  const reports = { ...REPORTS, reviewer: "pass bbbbbbb\n\n## Security\n\n1. [low] a.ts:1 — anyone logs in\n" };
  const { findings, held } = leftOpen(project, recordOf(reports));
  assert.deepEqual(findings, ["security-reviewer, weak points: read.ts:3 — no bound on the input"]);
  assert.deepEqual(held, []);
  const kept = join(sharedStateFolder(project.root), "review/0007-add-login/reviewer-report.md");
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, "pass\n");
  assert.deepEqual(leftOpen(project, recordOf(reports)).held, [kept.replaceAll("\\", "/")]);
});

test("a record that left nothing open has no finding, and neither has a change that nobody reviewed", () => {
  const clean = recordOf({ reviewer: "pass bbbbbbb\n", "security-reviewer": "pass bbbbbbb\n" });
  for (const record of [clean, [], reviewRecord("0007-add-login", []), ["None: the quick lane has no review."]])
    assert.deepEqual(leftOpen(bare(), record), NONE);
});

test("what a hand wrote in a record, in a quote or outside every one, is a finding of no reviewer by name", () => {
  assert.deepEqual(leftOpen(bare(), ["> 1. [low] a.ts:1 — a name"]).findings, ["a reviewer: 1. [low] a.ts:1 — a name"]);
  const { findings, held } = leftOpen(bare(), [...recordOf(REPORTS, true), "", "The guard is still open."]);
  assert.deepEqual(held, []);
  assert.equal(findings[0], "a reviewer: The guard is still open.");
  assert.equal(findings.length, 4);
});

test("a long line of marks is read in no more time than another", () => {
  const start = performance.now();
  leftOpen(bare(), ["**a**, ".repeat(50_000)]);
  assert.ok(performance.now() - start < 2000);
});
