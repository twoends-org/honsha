import assert from "node:assert/strict";
import { type EditAttempt, editRefusal, editRefused } from "../flow/edits.ts";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { test } from "node:test";

isolateGit();

const FILE = "docs/work/0007-add-login.md";

function workFile(lane: string, { approved = false, status = "open" } = {}): string {
  return [
    "# 0007 Add login",
    "",
    `- Lane: ${lane}`,
    `- Status: ${status}`,
    "",
    "## Plan",
    "",
    "Add the form, then the session.",
    "",
    approved ? 'Approved: "ok" (2026-12-06)' : "Approved: <what the person decided, with its day>",
    "",
  ].join("\n");
}

function attempt(over: Partial<EditAttempt> & { work?: string | null }): string | null {
  return editRefusal({
    path: "src/login.ts",
    branch: "work/0007-add-login",
    defaultBranch: () => "main",
    read: (path) => (path === FILE ? (over.work ?? null) : null),
    ...over,
  });
}

test("off a work's branch every edit is refused, with the way to open a work", () => {
  for (const branch of ["main", "feature/x", ""]) {
    const refusal = attempt({ branch, work: workFile("standard", { approved: true }) });
    assert.match(refusal ?? "", /No work is open/, branch);
    assert.match(refusal ?? "", /honsha work new/);
  }
});

test("the way to open a work names the default branch that was merged, whatever this branch names", () => {
  const project = joinedProject();
  mustGit(project, "switch", "--quiet", "--create", "dev");
  commitFile(project, "honsha.json", '{"defaultBranch": "dev"}\n');
  assert.match(editRefused(project, "src/login.ts") ?? "", /`honsha work new` opens the work, from main or from /);
});

test("before the plan is approved only the work's own file may be edited", () => {
  const work = workFile("standard");
  assert.match(attempt({ work }) ?? "", /The plan of 0007-add-login is not approved yet/);
  assert.match(attempt({ work, path: "docs/project/vision.md" }) ?? "", /not approved yet/);
  assert.equal(attempt({ work, path: FILE }), null);
});

test("once the plan is approved the project is open, in both lanes that have one", () => {
  for (const lane of ["standard", "planned"])
    assert.equal(attempt({ work: workFile(lane, { approved: true }) }), null, lane);
});

test("the quick lane, which has no plan, is open from the start", () => {
  assert.equal(attempt({ work: workFile("quick") }), null);
});

test("a lane that does not exist opens nothing", () => {
  assert.match(attempt({ work: workFile("fast") }) ?? "", /not approved yet/);
});

test("a closed work is edited again only once it is reopened", () => {
  const closed = workFile("standard", { approved: true, status: "closed" });
  assert.match(
    attempt({ work: closed }) ?? "",
    /is closed.+asks for more on it, or a check of its pull request failed, `honsha work reopen`/,
  );
  assert.equal(attempt({ work: closed, path: FILE }), null);
});

test("a work's branch without its file is said to lack it", () => {
  assert.match(attempt({ work: null }) ?? "", /docs\/work\/0007-add-login\.md is missing/);
});
