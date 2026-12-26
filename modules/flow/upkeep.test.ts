import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { type Project, projectAt, sharedStateFolder } from "../../base/project.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { reviewRecord, type Round } from "../review/report.ts";
import { leftOver, upkeepOfWorks } from "./upkeep.ts";
import { lineOf } from "../../base/report.ts";

isolateGit();

const KEPT = "review/0007-add-login/security-reviewer-report.md";

const work = (leftOverText: string): string =>
  `# 0007 Add login\n\n- Status: closed\n\n## Outcome\n\n### What changed\n\n- not this\n\n### Left over\n\n${leftOverText}\n\n### Review\n\nNone.\n`;

test("what a work left over is read item by item, each with all its lines", () => {
  const text = "- The first\n  goes on:\n  - with a part\n- The second\n\n  and its paragraph\n\n1. The third";
  assert.deepEqual(leftOver(work(text)), [
    "The first\n  goes on:\n  - with a part",
    "The second\n\n  and its paragraph",
    "1. The third",
  ]);
});

test("what a work left over with no list in it is one item, whole, and what stands before a list is one too", () => {
  assert.deepEqual(leftOver(work("Two lines\nof text.\n\nAnd a paragraph.")), [
    "Two lines\nof text.\n\nAnd a paragraph.",
  ]);
  assert.deepEqual(leftOver(work("Both wait:\n\n- one\n- two")), ["Both wait:", "one", "two"]);
});

test("a work that left nothing over has no item, and neither has a file without the section", () => {
  for (const nothing of ["nothing", "Nothing.", "none", ""]) assert.deepEqual(leftOver(work(nothing)), []);
  assert.deepEqual(leftOver("# 0007 Add login\n\n- Status: closed\n"), []);
});

const REPORT =
  "pass bbbbbbb\n\n## Findings\n\n1. [low] a.ts:1 — a name\n2. [low] b.ts:2 — another\n\n## Weak points\n\nThe pack names no scan.\n";

/** A closed work's file with the `Review` that the plugin writes of one round, where anyone reads the repository. */
function reviewed(): string {
  const round: Round = {
    round: 1,
    head: "b".repeat(40),
    base: "a".repeat(40),
    asked: "0",
    reviewers: ["reviewer", "security-reviewer"],
    reports: { reviewer: REPORT, "security-reviewer": REPORT },
    checks: { problem: null, said: [] },
  };
  const held = { because: "anyone can read it", agents: ["security-reviewer"], kept: () => KEPT };
  return `# 0007 Add login\n\n- Status: closed\n\n## Outcome\n\n### Review\n\n${reviewRecord([round], [], held).join("\n")}\n\n### Verification\n\n> not this\n`;
}

const file = (name: string): string => `docs/work/${name}.md`;

const linesOf = (project: Project, since: string | null): string[] => upkeepOfWorks(project, since).project.map(lineOf);

test("a review of the upkeep reads the works that were closed since the last one, one that was open then among them", () => {
  const repository = joinedProject();
  commitFile(repository, file("0001-one"), work("- the first"));
  commitFile(repository, file("0002-two"), work("- the second").replace("Status: closed", "Status: open"));
  const since = mustGit(repository, "rev-parse", "HEAD");
  commitFile(repository, file("0002-two"), work("- the second"));
  commitFile(repository, file("0003-three"), reviewed());
  commitFile(repository, file("notes"), work("- no work's"));
  const project = projectAt(repository);
  const lines = linesOf(project, since);
  assert.deepEqual(
    lines.filter((line) => line.startsWith("left ")),
    ["left     0002-two: the second"],
  );
  assert.equal(lines.filter((line) => line.startsWith("finding ")).length, 3);
  assert.match(lines.at(-1) ?? "", /^held {5}0003-three: .+; this clone keeps no report of it$/);
  assert.equal(linesOf(project, null).filter((line) => line.startsWith("left ")).length, 2);

  const kept = join(sharedStateFolder(repository), KEPT);
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, "pass\n");
  const named = linesOf(project, since).at(-1) ?? "";
  assert.ok(named.endsWith(`; read it in ${kept.replaceAll("\\", "/")}`), named);
});

test("a project with no closed work says so of each thing", () => {
  assert.deepEqual(upkeepOfWorks(projectAt(joinedProject()), null).project, [
    "ok       nothing is left over by the closed works that were read",
    "ok       no finding is left open in the closed works that were read",
    "ok       no closed work that was read holds back what a reviewer left open",
  ]);
});

test("with the review off nothing is said of what the reviewers left open, which nobody looked at", () => {
  const repository = joinedProject({ modulesOff: ["review"] });
  commitFile(repository, file("0003-three"), reviewed());
  assert.deepEqual(upkeepOfWorks(projectAt(repository), null).project, [
    "ok       nothing is left over by the closed works that were read",
  ]);
});
