import assert from "node:assert/strict";
import { test } from "node:test";
import { editRefusal, shellRefusal, type EditAttempt } from "./gate.ts";

/** What the guard says of a shell's line, on a work's branch unless another is given. */
const shell = (line: string, branch = "work/0007-add-login"): string | null =>
  shellRefusal({ line, branch, defaultBranch: "main" });

test("a shell's line that merges on the host, or into the default branch, is refused", () => {
  assert.match(shell("gh pr merge 12 --squash") ?? "", /The person merges: you never do/);
  assert.match(shell("cd app && gh pr merge") ?? "", /The person merges/);
  assert.match(shell("git merge work/0007-add-login", "main") ?? "", /The person merges into main/);
  assert.match(shell("git switch main && git merge --no-ff work/0007-add-login") ?? "", /merges into main/);
  assert.match(shell("git checkout main; git -C . merge work/0007-add-login") ?? "", /merges into main/);
});

test("a push to the default branch, a forced one and one past the guard are refused", () => {
  assert.match(shell("git push origin main") ?? "", /Only the person moves main/);
  assert.match(shell("git push origin work/0007-add-login:main") ?? "", /Only the person moves main/);
  assert.match(shell("git push origin HEAD:refs/heads/main") ?? "", /Only the person moves main/);
  assert.match(shell("git push", "main") ?? "", /Only the person moves main/);
  assert.match(shell("git switch main && git push origin") ?? "", /Only the person moves main/);
  for (const forced of ["--force", "-f", "--force-with-lease", "-uf origin x", "origin +work/0007-add-login"])
    assert.match(shell(`git push ${forced}`) ?? "", /never rewrites what the remote holds/, forced);
  assert.match(shell("git push --no-verify origin work/0007-add-login") ?? "", /never skips the pre-push guard/);
  assert.match(shell("git -c core.hooksPath=/dev/null push origin x") ?? "", /never skips the pre-push guard/);
  assert.match(shell("C:\\Git\\cmd\\git.exe push --force") ?? "", /never rewrites/);
});

test("what a work needs of git and gh goes on", () => {
  const fine = [
    "git status --short",
    "git push --set-upstream origin work/0007-add-login",
    "git push origin work/0012-main-menu",
    "git merge main",
    "git log --oneline main..HEAD | head -5",
    "git diff main -- src/push.ts",
    "git switch main && git pull --ff-only && git switch work/0007-add-login && git merge main",
    "git merge --abort",
    "gh pr create --base main --head work/0007-add-login",
    "gh pr view 12",
    'echo "git push --force"',
    "FORCE=1 pnpm test",
  ];
  for (const line of fine) assert.equal(shell(line), null, line);
  assert.equal(shell("git fetch origin && git log origin/main", "main"), null);
});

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
    approved ? 'Approved: "ok" (2026-12-06)' : "Approved: <the person's words, and the date>",
    "",
  ].join("\n");
}

function attempt(over: Partial<EditAttempt> & { work?: string | null }): string | null {
  return editRefusal({
    path: "src/login.ts",
    hasCommit: true,
    branch: "work/0007-add-login",
    defaultBranch: "main",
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
  assert.match(attempt({ work: closed }) ?? "", /is closed.*honsha work reopen/);
  assert.equal(attempt({ work: closed, path: FILE }), null);
});

test("a work's branch without its file is said to lack it", () => {
  assert.match(attempt({ work: null }) ?? "", /docs\/work\/0007-add-login\.md is missing/);
});

test("a repository with no commit yet is open, since no work can start there", () => {
  assert.equal(attempt({ hasCommit: false, branch: "main" }), null);
});
