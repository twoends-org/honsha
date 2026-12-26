import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { projectAt, sharedStateFolder } from "../../base/project.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { reviewRecord, type Round } from "../review/report.ts";
import { leftOver, openFindings, upkeepOfWorks } from "./upkeep.ts";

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

/** A closed work's file with the `Review` that the plugin writes of one round. */
function reviewed(reports: Round["reports"], anyoneReads = false): string {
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
    kept: () => KEPT,
  };
  return `# 0007 Add login\n\n- Status: closed\n\n## Outcome\n\n### Review\n\n${reviewRecord([round], [], anyoneReads ? held : null).join("\n")}\n\n### Verification\n\n> not this\n`;
}

const REPORTS: Round["reports"] = {
  reviewer:
    "pass bbbbbbb\n\n## Findings\n\n1. [low] a.ts:1 — a name\n   that says little\n2. [low] b.ts:2 — another\n\n## Weak points\n\nThe pack names no scan.\n",
  "security-reviewer": "pass bbbbbbb\n\n## Findings\n\nnone\n\n## Weak points\n\n- read.ts:3 — no bound on the input\n",
};

test("what the last round left open is read from what the review writes, with its reviewer and its part", () => {
  assert.deepEqual(openFindings(reviewed(REPORTS)), {
    findings: [
      { from: "reviewer, findings", text: "1. [low] a.ts:1 — a name\n   that says little" },
      { from: "reviewer, findings", text: "2. [low] b.ts:2 — another" },
      { from: "reviewer, weak points", text: "The pack names no scan." },
      { from: "security-reviewer, weak points", text: "read.ts:3 — no bound on the input" },
    ],
    held: false,
  });
});

test("where the file says that a security reviewer's text is not written there, the work is held", () => {
  const { findings, held } = openFindings(reviewed(REPORTS, true));
  assert.ok(held);
  assert.deepEqual(new Set(findings.map(({ from }) => from)), new Set(["reviewer, findings", "reviewer, weak points"]));
});

test("a review that left nothing open has no finding, and neither has a file without a review", () => {
  const clean = reviewed({ reviewer: "pass bbbbbbb\n", "security-reviewer": "pass bbbbbbb\n" });
  assert.deepEqual(openFindings(clean), { findings: [], held: false });
  assert.deepEqual(openFindings("# 0007 Add login\n"), { findings: [], held: false });
});

test("what a hand quoted in a review under no reviewer is a finding all the same", () => {
  const text = "## Outcome\n\n### Review\n\n> 1. [low] a.ts:1 — a name\n";
  assert.deepEqual(openFindings(text).findings, [{ from: "a reviewer", text: "1. [low] a.ts:1 — a name" }]);
});

test("what a hand wrote in a review outside every quote is a finding too, and what the review writes there is none", () => {
  const text = reviewed(REPORTS, true).replace("### Verification", "The guard is still open.\n\n### Verification");
  const { findings, held } = openFindings(text);
  assert.ok(held);
  assert.deepEqual(findings[0], { from: "a reviewer", text: "The guard is still open." });
  assert.equal(findings.length, 4);
  const quick = "## Outcome\n\n### Review\n\nNone: the quick lane has no review.\n";
  for (const none of [quick, quick.replace(/: the.*/, ".")]) assert.deepEqual(openFindings(none).findings, []);
});

test("a long line of marks is read in no more time than another", () => {
  const start = performance.now();
  openFindings(`## Outcome\n\n### Review\n\n${"**a**, ".repeat(50_000)}\n`);
  assert.ok(performance.now() - start < 2000);
});

const file = (name: string): string => `docs/work/${name}.md`;

test("a review of the upkeep reads the works that were closed since the last one, one that was open then among them", () => {
  const repository = joinedProject();
  commitFile(repository, file("0001-one"), work("- the first"));
  commitFile(repository, file("0002-two"), work("- the second").replace("Status: closed", "Status: open"));
  const since = mustGit(repository, "rev-parse", "HEAD");
  commitFile(repository, file("0002-two"), work("- the second"));
  commitFile(repository, file("0003-three"), reviewed(REPORTS, true));
  commitFile(repository, file("notes"), work("- no work's"));
  const project = projectAt(repository);
  const lines = upkeepOfWorks(project, since).project;
  assert.deepEqual(
    lines.filter((line) => line.startsWith("left ")),
    ["left     0002-two: the second"],
  );
  assert.equal(lines.filter((line) => line.startsWith("finding ")).length, 3);
  assert.match(lines.at(-1) ?? "", /^held {5}0003-three: .+; this clone keeps no report of it$/);
  assert.equal(upkeepOfWorks(project, null).project.filter((line) => line.startsWith("left ")).length, 2);

  const kept = join(sharedStateFolder(repository), KEPT);
  mkdirSync(dirname(kept), { recursive: true });
  writeFileSync(kept, "pass\n");
  const named = upkeepOfWorks(project, since).project.at(-1) ?? "";
  assert.ok(named.endsWith(`; read it in ${kept.replaceAll("\\", "/")}`), named);
});

test("a project with no closed work says so of each thing", () => {
  assert.deepEqual(upkeepOfWorks(projectAt(joinedProject()), null).project, [
    "ok       nothing is left over by the closed works that were read",
    "ok       no finding is left open in the closed works that were read",
    "ok       no closed work that was read holds back what a reviewer left open",
  ]);
});
