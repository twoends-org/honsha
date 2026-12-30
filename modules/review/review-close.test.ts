import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import type { Readers } from "../../base/readers.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder, temporaryOrigin } from "../../base/testing.ts";
import { workCheck, workReopen } from "../flow/close.ts";
import { workNew } from "../flow/open.ts";
import { closeOnYes, fillWork } from "../flow/testing.ts";
import { workClear } from "../flow/update.ts";
import { isClosed, parseWork } from "../flow/work-file.ts";
import { capture, failRound, head, NOW, record, runReview, workWithChange, roundFile, NAME } from "./review-testing.ts";
import { review, reviewChecks } from "./rounds.ts";
import { reviewAndCheck } from "./testing.ts";
import { readRounds } from "./state.ts";
import { test } from "node:test";

isolateGit();

const keptFile = (repository: string, reviewer: string): string =>
  join(repository, ".git", "honsha", "review", NAME, `${reviewer}-report.md`);

/** `readers` is the host's answer on who reads the repository, and `asked` how many times it was asked. */
function reviewedOnGitHub(
  readers: Readers,
  profile: object = {},
): { repository: string; shown: string; asked: number } {
  const verify = ['node -e "process.exit(0)"'];
  const repository = workWithChange("auth.js", "standard", { provider: "github", verify, ...profile });
  // The close pushes the work's branch where the project has a host.
  const remote = temporaryOrigin();
  mustGit(repository, "remote", "add", "origin", remote);
  let asked = 0;
  const host = (): Readers => {
    asked += 1;
    return readers;
  };
  const shown = capture((log) => reviewAndCheck(repository, log, host));
  record(repository, "reviewer", "pass");
  return { repository, shown, asked };
}

const LOOSELY = "1. [low] auth.js:1 — the token is compared loosely";

test("a work of a lane with a review is not closed before its change is reviewed", () => {
  const repository = workWithChange();
  const check = (): string => capture((log) => assert.throws(() => workCheck(repository, log), /cannot be closed yet/));
  assert.match(check(), /missing {2}the change has not been reviewed: run `honsha review`/);
  runReview(repository);
  assert.match(check(), /round 1 of the review still lacks the report of the reviewer/);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  assert.match(check(), /round 1 of the review failed/);
  commitFile(repository, "fix.txt", "fix\n");
  assert.match(check(), /the change is not the one that round 1 read/);
});

test("a work is not closed where the checks of its round did not end or failed, though its reviewer passed it", () => {
  const verify = ['node -e "process.exit(1)"'];
  const repository = workWithChange("src.txt", "standard", { verify });
  capture((log) => review(repository, log));
  record(repository, "reviewer", "pass");
  const check = (): string => capture((log) => assert.throws(() => workCheck(repository, log), /cannot be closed yet/));
  assert.match(check(), /missing {2}the checks of round 1 did not end: run `honsha review checks`/);
  assert.throws(() => reviewChecks(repository, () => {}), /round 1 does not pass/);
  assert.match(check(), /missing {2}round 1 of the review failed/);
});

test("a work whose reviewer failed the round is to be corrected, though the checks of the round did not end", () => {
  const repository = workWithChange();
  capture((log) => review(repository, log));
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  const shown = capture((log) => assert.throws(() => workCheck(repository, log), /cannot be closed yet/));
  assert.match(shown, /missing {2}round 1 of the review failed: correct in one go/);
  assert.doesNotMatch(shown, /honsha review checks/);
});

test("a passed review closes the work, also after a commit of the work's file alone, and is written in it", () => {
  const repository = workWithChange();
  failRound(repository, "fix.txt");
  runReview(repository);
  const reviewed = head(repository).slice(0, 7);
  record(repository, "reviewer", "pass", "1. [low] src.txt:1 — a name");
  const file = join(repository, "docs", "work", `${NAME}.md`);
  commitFile(
    repository,
    join("docs", "work", `${NAME}.md`),
    readFileSync(file, "utf8").replace("It is done.\n\n### Deviations", "It is done, and fixed.\n\n### Deviations"),
  );

  closeOnYes(repository, NOW, () => {});
  const work = parseWork(readFileSync(file, "utf8"));
  assert.equal(work.header.get("Status"), "closed");
  const section = work.sections.get("Outcome/Review")?.join("\n") ?? "";
  assert.match(section, /- Round 1, on [0-9a-f]{7}: reviewer fail \(1 medium\)/);
  assert.match(section, new RegExp(`- Round 2, on ${reviewed}: reviewer pass \\(1 low\\)`));
  assert.match(
    section,
    /What the last round left open, in the reviewers' words:\n\n\*\*reviewer\*\*, findings:\n\n> 1\. \[low\] src\.txt:1 — a name\n/,
  );
  assert.doesNotMatch(section, /> pass|## Findings/);
  assert.match(work.sections.get("Outcome/Verification")?.join("\n") ?? "", /Verified on commit/);
});

test("after a passed round, a commit of another file under the works' folder is a change that the round did not read", () => {
  const repository = workWithChange();
  runReview(repository);
  record(repository, "reviewer", "pass");
  commitFile(repository, "docs/work/notes.md", "A note.\n");
  const shown = capture((log) => assert.throws(() => workCheck(repository, log), /cannot be closed yet/));
  assert.match(shown, /the change is not the one that round 1 read/);
});

test("in a repository that anyone can read, a close commits no word of what the security reviewer found", () => {
  const repository = workWithChange("auth.js", "standard", { public: true, verify: ['node -e "process.exit(0)"'] });
  runReview(repository);
  const first = record(repository, "reviewer", "pass", "1. [low] auth.js:1 — a name");
  assert.doesNotMatch(first, /Anyone can read this repository/);

  const told = record(repository, "security-reviewer", "pass", "1. [low] auth.js:1 — the token is compared loosely");
  assert.match(told, /Anyone can read this repository/);
  assert.match(
    told,
    /What the security-reviewer found, and this change does not correct, is told to the person in the session alone:\nwrite it in no file, lesson or commit's message\. A file that has to speak of it, or of what the person decided on it, names its round and its number\.$/im,
  );

  closeOnYes(repository, NOW, () => {});
  const committed = mustGit(repository, "show", `HEAD:docs/work/${NAME}.md`);
  assert.match(committed, /security-reviewer pass \(1 low\)/);
  assert.match(committed, /\*\*reviewer\*\*, findings:\n\n> 1\. \[low\] auth\.js:1 — a name/);
  assert.match(committed, /\*\*security-reviewer\*\*: .*anyone can read this repository/);
  assert.doesNotMatch(committed, /compared loosely/);
  assert.match(readFileSync(roundFile(repository, 1, "security-reviewer.md"), "utf8"), /compared loosely/);
  assert.match(readFileSync(keptFile(repository, "security-reviewer"), "utf8"), /compared loosely/);
  assert.match(committed, /Its report is kept on the machine that ended the change/);
  assert.ok(committed.includes(`\`review/${NAME}/security-reviewer-report.md\``), committed);
});

test("where a repository was made public after its last round, the close waits before it writes what was found of the security", () => {
  const { repository } = reviewedOnGitHub("some");
  record(repository, "security-reviewer", "pass", LOOSELY);
  const check = (readers: Readers): string => capture((log) => workCheck(repository, log, () => readers));
  const WRITES = /^- the close writes in the work's file what the review found of the security, in its words, and /m;
  for (const readers of ["anyone", { unknown: "no answer" }] as const) {
    assert.match(check(readers), WRITES);
    assert.match(check(readers), /, and stop: run `honsha work close` once they say yes\.$/m);
  }
  assert.doesNotMatch(check("some"), WRITES);

  const { repository: clean } = reviewedOnGitHub("some");
  record(clean, "security-reviewer", "pass");
  assert.doesNotMatch(
    capture((log) => workCheck(clean, log, () => "anyone")),
    WRITES,
  );

  const { repository: asPublic } = reviewedOnGitHub("anyone");
  record(asPublic, "security-reviewer", "pass", LOOSELY);
  assert.doesNotMatch(
    capture((log) => workCheck(asPublic, log, () => "anyone")),
    WRITES,
  );
});

test("a close commits no word of what the general reviewer saw of the security, and the person is told where it is", () => {
  const repository = workWithChange();
  runReview(repository);
  const seen = "none\n\n## Security\n\n1. [low] src.txt:1 — the token is compared loosely";
  assert.match(
    record(repository, "reviewer", "pass", seen),
    /^Under "Security" it names what somebody could use \(1 line\)\. .* told to the person in the session alone: write of it in no file, lesson or commit's message\.$/m,
  );
  const checked = capture((log) => workCheck(repository, log));
  assert.match(checked, /^The reviewer's last report holds 1 line under "Security", and no commit says what\.$/m);
  closeOnYes(repository, NOW, () => {});
  const committed = mustGit(repository, "show", `HEAD:docs/work/${NAME}.md`);
  assert.doesNotMatch(committed, /compared loosely/);
  assert.ok(committed.includes(`\`review/${NAME}/reviewer-report.md\``), committed);
  assert.match(readFileSync(keptFile(repository, "reviewer"), "utf8"), /compared loosely/);
});

test("in a public project, the security reviewer's last report outlives the worktree that the work was done in", () => {
  const repository = joinedProject({ public: true, verify: ['node -e "process.exit(0)"'] });
  const tree = join(temporaryFolder(), "session");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", tree, "main");
  workNew(tree, { slug: "add-login", lane: "standard", now: NOW }, () => {});
  fillWork(tree, NAME);
  commitFile(tree, "auth.js", "one\n");
  runReview(tree);
  record(tree, "reviewer", "pass");
  record(tree, "security-reviewer", "pass", "1. [low] auth.js:1 — the token is compared loosely");
  closeOnYes(tree, NOW, () => {});
  const branch = mustGit(tree, "branch", "--show-current");

  const kept = keptFile(repository, "security-reviewer");
  // The rounds themselves are in the worktree's own folder of git, and go with it.
  assert.match(readFileSync(kept, "utf8"), /compared loosely/);
  mustGit(repository, "merge", "--quiet", "--no-ff", "--message", `Merge ${branch}`, branch);
  capture((log) => workClear(repository, log));
  assert.ok(!existsSync(tree), "the worktree's folder is still there");
  assert.equal(mustGit(repository, "worktree", "list").split("\n").length, 1);
  assert.ok(
    !existsSync(join(repository, ".git", "worktrees")) ||
      readdirSync(join(repository, ".git", "worktrees")).length === 0,
  );

  assert.match(readFileSync(kept, "utf8"), /compared loosely/);
  const committed = mustGit(repository, "show", `HEAD:docs/work/${NAME}.md`);
  assert.ok(committed.includes(`\`review/${NAME}/security-reviewer-report.md\``), committed);
  assert.doesNotMatch(committed, /compared loosely/);
});

test("a close that cannot keep the reports stops before it writes the work's file or its record", () => {
  const repository = workWithChange("auth.js", "standard", { public: true, verify: ['node -e "process.exit(0)"'] });
  runReview(repository);
  record(repository, "reviewer", "pass");
  record(repository, "security-reviewer", "pass", "1. [low] auth.js:1 — the token is compared loosely");
  // A folder where the kept report goes: the copy cannot be made.
  mkdirSync(keptFile(repository, "security-reviewer"), { recursive: true });
  assert.throws(
    () => closeOnYes(repository, NOW, () => {}),
    /the security-reviewer's report could not be kept at .*security-reviewer-report\.md: .*Nothing of the change's end was written.*run this again/s,
  );
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.ok(!isClosed(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8")));
  assert.ok(
    !existsSync(join(repository, ".git", "honsha", "closed-work.mark")),
    "the close recorded what it did not write",
  );
  rmSync(keptFile(repository, "security-reviewer"), { recursive: true });
  closeOnYes(repository, NOW, () => {});
  assert.match(readFileSync(keptFile(repository, "security-reviewer"), "utf8"), /compared loosely/);
});

test("a work that is closed, reopened and closed again keeps the reports of its last round", () => {
  const repository = workWithChange("auth.js", "standard", { public: true, verify: ['node -e "process.exit(0)"'] });
  runReview(repository);
  record(repository, "reviewer", "pass");
  record(repository, "security-reviewer", "pass", "1. [low] auth.js:1 — the token is compared loosely");
  closeOnYes(repository, NOW, () => {});
  assert.match(readFileSync(keptFile(repository, "security-reviewer"), "utf8"), /compared loosely/);

  workReopen(repository, NOW, () => {});
  commitFile(repository, "other.js", "two\n");
  mustGit(repository, "commit", "--all", "--message", "reopen the work");
  runReview(repository);
  record(repository, "reviewer", "pass");
  record(repository, "security-reviewer", "pass", "1. [low] other.js:1 — a new word");
  closeOnYes(repository, NOW, () => {});
  const kept = readFileSync(keptFile(repository, "security-reviewer"), "utf8");
  assert.match(kept, /a new word/);
  assert.doesNotMatch(kept, /compared loosely/);
});

test("where GitHub cannot be asked who reads the repository, a close commits no word of what the security reviewer found", () => {
  const { repository, shown, asked } = reviewedOnGitHub({ unknown: "HTTP 500" });
  assert.equal(asked, 1);
  assert.match(
    shown,
    /^warning {2}whether anyone can read the repository on its host is not known: it could not be read \(HTTP 500\)\. What is not known is taken as if anyone could: what the security-reviewer leaves open is committed as its count alone, and kept whole on this machine$/m,
  );
  assert.equal(readRounds(repository, NAME).at(-1)?.readers, "unknown");
  const told = record(repository, "security-reviewer", "pass", LOOSELY);
  assert.match(
    told,
    /^The repository's host could not be asked who can read it, and what is not known is taken as if anyone could\. So what the security-reviewer found, and this change does not correct, is told to the person in the session alone:$/m,
  );
  closeOnYes(repository, NOW, () => {});
  const committed = mustGit(repository, "show", `HEAD:docs/work/${NAME}.md`);
  assert.match(committed, /security-reviewer pass \(1 low\)/);
  assert.match(
    committed,
    /\*\*security-reviewer\*\*: what it left open is not written here, since the repository's host could not be asked who can read it, and what is not known is taken as if anyone could\. Its report is kept on the machine that ended the change/,
  );
  assert.doesNotMatch(committed, /compared loosely/);
  assert.match(readFileSync(keptFile(repository, "security-reviewer"), "utf8"), /compared loosely/);
});

test("where GitHub says that anyone reads the repository and the profile does not, the close commits as the profile should say", () => {
  const { repository, shown } = reviewedOnGitHub("anyone");
  assert.match(
    shown,
    /^warning {2}anyone can read the repository on its host, and the profile does not say so: .* as a change of the project\. Until then what the security-reviewer leaves open is committed as its count alone, and kept whole on this machine$/m,
  );
  const told = record(repository, "security-reviewer", "pass", LOOSELY);
  assert.match(
    told,
    /^Anyone can read this repository on its host, which the profile does not say\. So what the security-reviewer found/m,
  );
  closeOnYes(repository, NOW, () => {});
  const committed = mustGit(repository, "show", `HEAD:docs/work/${NAME}.md`);
  assert.match(
    committed,
    /not written here, since anyone can read this repository on its host, which the profile does not say\. Its report/,
  );
  assert.doesNotMatch(committed, /compared loosely/);
});

test("where GitHub says that not everyone reads the repository, the close writes what the security reviewer left open", () => {
  const { repository, shown, asked } = reviewedOnGitHub("some");
  assert.equal(asked, 1);
  assert.doesNotMatch(shown, /^warning/m);
  const told = record(repository, "security-reviewer", "pass", LOOSELY);
  assert.doesNotMatch(told, /is written in no committed file|where its report is kept/);
  closeOnYes(repository, NOW, () => {});
  assert.match(mustGit(repository, "show", `HEAD:docs/work/${NAME}.md`), /compared loosely/);
  assert.equal(reviewedOnGitHub("anyone", { public: true }).asked, 0);
});

test("where there is no host to ask and nobody said who reads the repository, the review warns and the close commits the count alone", () => {
  const { repository, shown, asked } = reviewedOnGitHub("some", { provider: "other" });
  assert.equal(asked, 0);
  assert.match(
    shown,
    /^warning {2}the profile here and a merged one do not both say whether anyone can read this repository, and the plugin knows no host of it to ask\. .+: what the security-reviewer leaves open is committed as its count alone, and kept whole on this machine$/m,
  );
  assert.equal(readRounds(repository, NAME).at(-1)?.readers, "unsaid");
  const told = record(repository, "security-reviewer", "pass", LOOSELY);
  assert.match(
    told,
    /^The profile here and a merged one do not both say whether anyone can read this repository .+ is told to the person in the session alone:$/m,
  );
  closeOnYes(repository, NOW, () => {});
  const committed = mustGit(repository, "show", `HEAD:docs/work/${NAME}.md`);
  assert.match(committed, /security-reviewer pass \(1 low\)/);
  assert.match(committed, /not written here, since the profile here and a merged one do not both say/);
  assert.doesNotMatch(committed, /compared loosely/);
  assert.match(readFileSync(keptFile(repository, "security-reviewer"), "utf8"), /compared loosely/);
});

test("a branch that calls the repository private, on a host that the plugin does not know, has nothing more written in its file", () => {
  const verify = ['node -e "process.exit(0)"'];
  const repository = workWithChange("auth.js", "standard", { provider: "github", public: true, verify });
  mustGit(repository, "remote", "add", "origin", temporaryOrigin());
  commitFile(repository, "honsha.json", `${JSON.stringify({ provider: "other", public: false, verify })}\n`);
  runReview(repository);
  record(repository, "reviewer", "pass");
  assert.match(
    record(repository, "security-reviewer", "pass", LOOSELY),
    /^Anyone can read this repository \(`public`/m,
  );
  closeOnYes(repository, NOW, () => {});
  assert.doesNotMatch(mustGit(repository, "show", `HEAD:docs/work/${NAME}.md`), /compared loosely/);
});

test("in a repository that anyone can read, the pull request's text holds no word of what the security reviewer found", () => {
  const remote = temporaryOrigin();
  const profile = { public: true, provider: "other", verify: ['node -e "process.exit(0)"'] };
  const repository = workWithChange("auth.js", "standard", profile);
  mustGit(repository, "remote", "add", "origin", remote);
  runReview(repository);
  record(repository, "reviewer", "pass");
  record(repository, "security-reviewer", "pass", "1. [low] auth.js:1 — the token is compared loosely");
  closeOnYes(repository, NOW, () => {});
  const text = readFileSync(join(repository, ".git", "honsha", "pull-request", `${NAME}.md`), "utf8");
  assert.match(text, /security-reviewer pass \(1 low\)/);
  assert.match(text, /\*\*security-reviewer\*\*: .*anyone can read this repository/);
  assert.doesNotMatch(text, /compared loosely/);
});
