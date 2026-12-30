import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { markChecked } from "./checked.ts";
import { mustGit, tryGit } from "../../base/git.ts";
import {
  commitFile,
  givenOrigin,
  isolateGit,
  joinedProject,
  temporaryFolder,
  temporaryOrigin,
} from "../../base/testing.ts";
import { NOT_READY, workCheck, workClose, workReopen } from "./close.ts";
import { recordClose } from "./closed.ts";
import { workLane } from "./open.ts";
import { closeOnYes, fillWork } from "./testing.ts";
import { momentOf } from "../../base/days.ts";
import { parseWork } from "./work-file.ts";
import { capture, open, LATER, NOW, PASSES } from "./work-testing.ts";
import { test } from "node:test";

isolateGit();

function checkedAt(repository: string, ready: Date): void {
  markChecked(repository, mustGit(repository, "rev-parse", "HEAD"), [], ready.getTime());
}

test("a work closes on the commit that a check passed on, and on no later one", () => {
  const repository = joinedProject();
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  const status = (): string | undefined =>
    parseWork(readFileSync(join(repository, "docs", "work", "0001-add-login.md"), "utf8")).header.get("Status");
  assert.throws(() => workClose(repository, NOW, () => {}), { message: NOT_READY });
  workCheck(repository, () => {});
  commitFile(repository, "more.txt", "more\n");
  assert.throws(() => workClose(repository, NOW, () => {}), { message: NOT_READY });
  assert.equal(status(), "open");

  workCheck(repository, () => {});
  workClose(repository, NOW, () => {});
  assert.equal(status(), "closed");
  assert.match(
    capture((log) => workClose(repository, NOW, log)),
    /is closed already/,
  );
});

test("a status that says closed, and that the close did not write, closes nothing and pushes nothing", () => {
  const remote = temporaryOrigin();
  const repository = joinedProject({ verify: [PASSES], provider: "other" });
  givenOrigin(repository, remote);
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  const file = join(repository, "docs", "work", "0001-add-login.md");
  const before = mustGit(repository, "rev-parse", "HEAD");

  // Written by hand and not committed, as a close that was cut short would have left it.
  writeFileSync(file, readFileSync(file, "utf8").replace("- Status: open", "- Status: closed"));
  assert.throws(() => workClose(repository, NOW, () => {}), /`honsha work close` did not write it/);
  assert.equal(mustGit(repository, "rev-parse", "HEAD"), before);
  // Written by hand and committed, as a close whose push failed would have left it.
  mustGit(repository, "commit", "--all", "--message", "docs(work): close 0001-add-login");
  assert.throws(() => workClose(repository, NOW, () => {}), /`honsha work close` did not write it/);
  assert.equal(tryGit(remote, "--git-dir=.", "rev-parse", "--verify", "refs/heads/work/0001-add-login").ok, false);

  workReopen(repository, NOW, () => {});
  mustGit(repository, "commit", "--all", "--message", "docs(work): reopen 0001-add-login");
  assert.throws(() => workClose(repository, NOW, () => {}), { message: NOT_READY });
  closeOnYes(repository, NOW, () => {});
  assert.ok(tryGit(remote, "--git-dir=.", "rev-parse", "--verify", "refs/heads/work/0001-add-login").ok);
  assert.match(
    capture((log) => workClose(repository, NOW, log)),
    /is closed already/,
  );
  writeFileSync(file, `${readFileSync(file, "utf8")}\nA line added after the close.\n`);
  assert.throws(() => workClose(repository, NOW, () => {}), /`honsha work close` did not write it/);
  assert.throws(() => workCheck(repository, () => {}), /`honsha work close` did not write it/);
});

test("a close is taken up again for the change that it verified, and for no commit made after it", () => {
  const remote = temporaryFolder();
  const repository = joinedProject({ verify: [PASSES], provider: "other" });
  mustGit(repository, "remote", "add", "origin", remote);
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  const file = join(repository, "docs", "work", "0001-add-login.md");
  // No repository is there yet, so the push fails.
  assert.throws(() => closeOnYes(repository, NOW, () => {}), /the work is closed, and its push failed/);
  const closed = readFileSync(file, "utf8");
  mustGit(remote, "init", "--bare", "--initial-branch", "main");

  commitFile(repository, "more.txt", "nobody checked this\n");
  assert.throws(() => workClose(repository, NOW, () => {}), /commits were made after the close/);
  assert.equal(tryGit(remote, "--git-dir=.", "rev-parse", "--verify", "refs/heads/work/0001-add-login").ok, false);
  // Taken back by another commit, it is still in the history that the push would send.
  mustGit(repository, "revert", "--no-edit", "HEAD");
  assert.throws(() => workClose(repository, NOW, () => {}), /commits were made after the close/);
  assert.throws(() => workCheck(repository, () => {}), /commits were made after the close/);

  workReopen(repository, NOW, () => {});
  writeFileSync(file, closed);
  assert.throws(() => workClose(repository, NOW, () => {}), /`honsha work close` did not write it/);
  assert.equal(tryGit(remote, "--git-dir=.", "rev-parse", "--verify", "refs/heads/work/0001-add-login").ok, false);
});

test("a close is taken up again only over the history that it verified, as it was", () => {
  const repository = joinedProject({ verify: [PASSES], provider: "other" });
  // No repository is there, so the push fails and the work is left closed.
  mustGit(repository, "remote", "add", "origin", temporaryFolder());
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  assert.throws(() => closeOnYes(repository, NOW, () => {}), /the work is closed, and its push failed/);
  const close = mustGit(repository, "rev-parse", "HEAD");
  const closed = readFileSync(join(repository, "docs", "work", "0001-add-login.md"), "utf8");
  const pushFails = /the work is closed, and its push failed/;
  assert.throws(() => workClose(repository, NOW, () => {}), pushFails);

  // Back to before the commit that was verified.
  mustGit(repository, "reset", "--mixed", "HEAD~2");
  assert.throws(() => workClose(repository, NOW, () => {}), /is not in this branch's history any more/);
  mustGit(repository, "reset", "--mixed", close);
  assert.throws(() => workClose(repository, NOW, () => {}), pushFails);

  recordClose(repository, "0001-add-login", closed, "0".repeat(40));
  assert.throws(() => workClose(repository, NOW, () => {}), /is not in this branch's history any more/);
  recordClose(repository, "0001-add-login", closed, mustGit(repository, "rev-parse", "HEAD~1"));
  assert.throws(() => workClose(repository, NOW, () => {}), pushFails);

  // The merge itself changes nothing, so git's shorter history would leave these commits out.
  mustGit(repository, "switch", "--create", "side");
  commitFile(repository, "more.txt", "nobody checked this\n");
  mustGit(repository, "revert", "--no-edit", "HEAD");
  mustGit(repository, "switch", "work/0001-add-login");
  mustGit(repository, "merge", "--no-ff", "--no-edit", "side");
  assert.throws(() => workClose(repository, NOW, () => {}), /commits were made after the close/);
});

test("a close that is taken up again commits the work's file alone, whatever else is staged", () => {
  const repository = joinedProject();
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  closeOnYes(repository, NOW, () => {});
  // As a close that was cut short before its commit left it, with a file that someone staged meanwhile.
  mustGit(repository, "reset", "--soft", "HEAD~1");
  writeFileSync(join(repository, "staged.txt"), "nobody checked this\n");
  mustGit(repository, "add", "staged.txt");
  workClose(repository, NOW, () => {});
  assert.equal(mustGit(repository, "show", "--name-only", "--format=", "HEAD"), "docs/work/0001-add-login.md");
  assert.match(mustGit(repository, "status", "--porcelain"), /^A {2}staged\.txt$/);
});

test("a work takes a larger lane by a command, and a quick one gains the sections that it lacks", () => {
  const repository = joinedProject();
  open(repository, "add-login");
  const file = join(repository, "docs", "work", "0001-add-login.md");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(
      "<what the person asked, whole, in the language of the project's documents>",
      "Do it.",
    ),
  );
  assert.throws(() => workLane(repository, "quick", () => {}), /the work is in the quick lane already/);
  assert.throws(() => workLane(repository, "large", () => {}), /the lane must be quick, standard, planned/);

  const shown = capture((log) => workLane(repository, "planned", log));
  assert.match(shown, /^raised {3}docs\/work\/0001-add-login\.md: quick to planned$/m);
  assert.match(
    shown,
    /Fill Scope, Acceptance criteria and Plan in, run `honsha work plan`, then stop for the person's yes to the plan/,
  );
  const raised = readFileSync(file, "utf8");
  const work = parseWork(raised);
  assert.equal(work.header.get("Lane"), "planned");
  assert.deepEqual([...work.sections.keys()].slice(0, 5), [
    "Intent",
    "Scope",
    "Acceptance criteria",
    "Plan",
    "Outcome",
  ]);
  assert.match(raised, /^Do it\.$/m);
  assert.match(raised, /^Approved: <what the person decided, with its day>$/m);
  assert.match(shown, /^Before the plan, run `honsha topics`: /m);
  assert.throws(
    () => workLane(repository, "standard", () => {}),
    /a lane is never made smaller: the work is in the planned lane/,
  );
});

test("a raised lane leaves a line under Deviations, and the work cannot be closed until the reason is in its place", () => {
  const repository = joinedProject();
  open(repository, "add-login", "standard");
  fillWork(repository, "0001-add-login");
  const file = join(repository, "docs", "work", "0001-add-login.md");
  const shown = capture((log) => workLane(repository, "planned", log));
  assert.match(shown, /^Next: write why under Deviations, .+\. The work does not close without it\.$/m);
  assert.match(readFileSync(file, "utf8"), /### Deviations\n\n<why the work took the planned lane>\n\n### Left over/);
  mustGit(repository, "commit", "--all", "--message", "docs(work): raise the lane");
  const missing = capture((log) => assert.throws(() => workCheck(repository, log), /cannot be closed yet/));
  assert.match(missing, /^missing {2}docs\/work\/0001-add-login\.md: "Outcome: Deviations" is not filled in$/m);
});

test("a standard work that takes the planned lane keeps its plan and its approval", () => {
  const repository = joinedProject();
  open(repository, "add-login", "standard");
  fillWork(repository, "0001-add-login");
  const file = join(repository, "docs", "work", "0001-add-login.md");
  const before = readFileSync(file, "utf8");
  const shown = capture((log) => workLane(repository, "planned", log));
  assert.match(shown, /a plan that changes is approved again/);
  assert.equal(
    readFileSync(file, "utf8"),
    before
      .replace("- Lane: standard", "- Lane: planned")
      .replace("### Deviations\n\nnone\n", "### Deviations\n\n<why the work took the planned lane>\n"),
  );

  const closed = joinedProject();
  open(closed, "add-login");
  fillWork(closed, "0001-add-login");
  closeOnYes(closed, NOW, () => {});
  assert.throws(() => workLane(closed, "planned", () => {}), /is closed: `honsha work reopen` comes first/);
});

test("a closed work is reopened, worked on and closed again with a new verification and the development of both stretches", () => {
  const repository = joinedProject();
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  assert.throws(() => workReopen(repository, NOW, () => {}), /is open already/);
  // The two days that the person took to answer are not counted.
  checkedAt(repository, new Date(2026, 11, 6, 11, 30));
  workClose(repository, LATER, () => {});
  const file = join(repository, "docs", "work", "0001-add-login.md");
  const first = parseWork(readFileSync(file, "utf8")).header;
  assert.equal(first.get("Opened"), momentOf(NOW));
  assert.equal(first.get("Closed"), momentOf(LATER));
  assert.equal(first.get("Development"), "2h 30m");

  const reopening = new Date(2026, 11, 9, 9, 0);
  assert.match(
    capture((log) => workReopen(repository, reopening, log)),
    /^Next: do what the person asked, or correct the check that failed on the host, inside the work's scope/m,
  );
  const reopened = parseWork(readFileSync(file, "utf8")).header;
  assert.equal(reopened.get("Status"), "open");
  assert.ok(!reopened.has("Closed"));
  assert.equal(reopened.get("Reopened"), momentOf(reopening));
  assert.equal(reopened.get("Development"), "2h 30m");

  commitFile(repository, "more.txt", "more\n");
  mustGit(repository, "commit", "--all", "--message", "reopen");
  const verified = mustGit(repository, "rev-parse", "--short", "HEAD");
  // Nor are the days that the work lay closed.
  checkedAt(repository, new Date(2026, 11, 9, 9, 45));
  const closing = new Date(2026, 11, 10, 9, 0);
  workClose(repository, closing, () => {});
  const closed = parseWork(readFileSync(file, "utf8"));
  assert.equal(closed.header.get("Closed"), momentOf(closing));
  assert.equal(closed.header.get("Development"), "3h 15m");
  assert.ok(!closed.header.has("Reopened"));
  assert.match(
    closed.sections.get("Outcome/Verification")?.join("\n") ?? "",
    new RegExp(`Verified on commit ${verified} by .*, and closed on 2026-12-10 `),
  );
  assert.equal((readFileSync(file, "utf8").match(/Verified on commit/g) ?? []).length, 1);
});
