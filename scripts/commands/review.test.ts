import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { parseWork } from "../lib/work.ts";
import { commitFile, fillWork, isolateGit, joinedProject, mustGit } from "../lib/testing.ts";
import { readRounds, review, reviewRecord } from "./review.ts";
import { workCheck, workClose, workNew } from "./work.ts";

isolateGit();

const TODAY = "2026-12-06";
const NAME = "0001-add-login";
const NO_OPTIONS = { security: false, extra: false, answers: null };

/** An open work of the standard lane, its file complete, with one committed change of the project. */
function workWithChange(file = "src.txt"): string {
  const repository = joinedProject();
  workNew(repository, { slug: "add-login", lane: "standard", today: TODAY }, () => {});
  fillWork(repository, NAME);
  commitFile(repository, file, "one\n");
  return repository;
}

function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

const head = (repository: string): string => mustGit(repository, "rev-parse", "HEAD");
const roundFile = (repository: string, round: number, name: string): string =>
  join(repository, ".git", "honsha", "review", NAME, `round-${round}`, name);

function runReview(repository: string, options = NO_OPTIONS): string {
  return capture((log) => review(repository, options, log));
}

/** Records a report of the current commit with this verdict, and gives what the command says. */
function record(repository: string, reviewer: string, verdict: "pass" | "fail", findings = "none"): string {
  const answer = `${verdict} ${head(repository).slice(0, 10)}\n\n## Findings\n\n${findings}\n`;
  return capture((log) => reviewRecord(repository, reviewer, answer, log));
}

/** A whole round of the reviewer alone that fails, followed by a new commit of the author. */
function failRound(repository: string, change: string): void {
  runReview(repository);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  commitFile(repository, change, "fix\n");
}

test("a review builds the pack of the change, without the work's file, and names the reviewer", () => {
  const repository = workWithChange();
  const shown = runReview(repository);
  assert.match(shown, new RegExp(`Round 1 of 3, on commit ${head(repository).slice(0, 7)}`));
  assert.match(shown, /honsha:reviewer {3}Review pack: .*\/\.git\/honsha\/review\/0001-add-login\/round-1\/pack\.md/);
  assert.doesNotMatch(shown, /security/);
  assert.match(shown, /honsha review record reviewer/);

  const diff = readFileSync(roundFile(repository, 1, "diff.patch"), "utf8");
  assert.match(diff, /\+\+\+ b\/src\.txt/);
  assert.doesNotMatch(diff, /docs\/work/);
  const pack = readFileSync(roundFile(repository, 1, "pack.md"), "utf8");
  assert.match(pack, /### Intent\n\n> Do it\./);
  assert.match(pack, /### Plan\n\nOne step\.\n\nApproved: "ok"/);
  assert.match(pack, /A\tsrc\.txt/);
  assert.doesNotMatch(pack, /What changed|It is done\.\n\n### Deviations/);
  assert.ok(!existsSync(roundFile(repository, 1, "since.patch")));
});

test("a review runs the project's checks first, and the pack says that they passed on the commit", () => {
  const repository = workWithChange();
  const shown = runReview(repository);
  assert.match(shown, /^passed {3}node -e/);
  assert.match(readFileSync(roundFile(repository, 1, "pack.md"), "utf8"), /checks, which passed on this commit when the pack was built: `node -e "process\.exit\(0\)"`/);
  assert.match(readFileSync(join(repository, ".git", "honsha", "verify.log"), "utf8"), new RegExp(`^honsha verify, on ${head(repository)}\n`));
});

test("a change that fails the project's checks is not sent to the reviewers", () => {
  const repository = workWithChange();
  commitFile(repository, "honsha.json", `${JSON.stringify({ verify: ['node -e "process.exit(1)"'] })}\n`);
  assert.throws(() => runReview(repository), /the project's checks fail on this commit/);
  assert.deepEqual(readRounds(repository, NAME), []);
});

test("a flag that the paths make needless is said to be so", () => {
  const repository = workWithChange("auth.txt");
  assert.match(runReview(repository, { ...NO_OPTIONS, security: true }), /`--security` was not needed/);
});

test("a sensitive file, or the author's word, adds the security reviewer", () => {
  const byPath = workWithChange("auth.js");
  const shown = runReview(byPath);
  assert.match(shown, /Security is reviewed too: authentication, sessions or permissions: auth\.js/);
  assert.match(shown, /honsha:security-reviewer/);
  assert.match(readFileSync(roundFile(byPath, 1, "pack.md"), "utf8"), /Security is reviewed because of:/);

  const byWord = workWithChange();
  const worded = runReview(byWord, { ...NO_OPTIONS, security: true });
  assert.match(worded, /Security is reviewed too: the author's word \(`--security`\)/);
  assert.match(worded, /honsha:security-reviewer/);
  assert.deepEqual(readRounds(byWord, NAME)[0].reviewers, ["reviewer", "security-reviewer"]);
});

test("the quick lane has no review, and a branch that changes only its work's file has nothing to review", () => {
  const quick = joinedProject();
  workNew(quick, { slug: "add-login", lane: "quick", today: TODAY }, () => {});
  fillWork(quick, NAME);
  assert.match(runReview(quick), /The quick lane has no review/);

  const empty = joinedProject();
  workNew(empty, { slug: "add-login", lane: "standard", today: TODAY }, () => {});
  fillWork(empty, NAME);
  assert.throws(() => runReview(empty), /there is nothing to review/);
});

test("the reviewers read a commit: uncommitted changes stop the review", () => {
  const repository = workWithChange();
  commitFile(repository, "more.txt", "x\n");
  mustGit(repository, "reset", "--soft", "HEAD~1");
  assert.throws(() => runReview(repository), /changes that are not committed/);
});

test("a report is recorded for its round's reviewer and commit alone, once", () => {
  const repository = workWithChange();
  assert.throws(() => record(repository, "reviewer", "pass"), /no round is open/);
  runReview(repository);
  assert.throws(() => record(repository, "security-reviewer", "pass"), /is read by reviewer, and "security-reviewer" is not among them/);
  assert.throws(() => reviewRecord(repository, "reviewer", "Looks good to me!", () => {}), /a report opens with/);
  assert.throws(() => reviewRecord(repository, "reviewer", "pass 0000000\n", () => {}), /it is not this round's/);
  assert.match(record(repository, "reviewer", "pass", "1. [low] src.txt:1 — a name"), /recorded reviewer: pass \(1 low\)\n\nRound 1 passed/);
  assert.throws(() => record(repository, "reviewer", "pass"), /is recorded already/);
});

test("with two reviewers the round waits for both reports", () => {
  const repository = workWithChange("auth.js");
  runReview(repository);
  assert.match(record(repository, "reviewer", "pass"), /Still to record in round 1: security-reviewer/);
  assert.match(runReview(repository), /Start this agent.*\n {2}honsha:security-reviewer/);
  assert.match(record(repository, "security-reviewer", "pass"), /Round 1 passed/);
  assert.match(runReview(repository), /The review passed already on this change, in round 1/);
});

test("a grave hole that was there before is told to the person at once", () => {
  const repository = workWithChange("auth.js");
  runReview(repository);
  const shown = record(repository, "security-reviewer", "pass", "1. [high, pre-existing] auth.js:1 — anyone logs in");
  assert.match(shown, /was there before this change: tell the person now/);
});

test("a round that failed is not run again on the same change", () => {
  const repository = workWithChange();
  runReview(repository);
  assert.match(record(repository, "reviewer", "fail", "1. [high] src.txt:1 — wrong"), /Round 1 failed\. Correct in one go/);
  assert.throws(() => runReview(repository), /round 1 failed, and the change is the same/);
});

test("the next round gives the reviewers what changed, their last report and the author's answers", () => {
  const repository = workWithChange();
  assert.throws(() => runReview(repository, { ...NO_OPTIONS, answers: "1. It is right." }), /the first round takes no answers/);
  failRound(repository, "fix.txt");
  const shown = runReview(repository, { ...NO_OPTIONS, answers: "1. It is right, because of this." });
  assert.match(shown, /Round 2 of 3/);
  const since = readFileSync(roundFile(repository, 2, "since.patch"), "utf8");
  assert.match(since, /\+\+\+ b\/fix\.txt/);
  assert.doesNotMatch(since, /src\.txt/);
  assert.match(readFileSync(roundFile(repository, 2, "diff.patch"), "utf8"), /src\.txt[\s\S]*fix\.txt|fix\.txt[\s\S]*src\.txt/);
  const pack = readFileSync(roundFile(repository, 2, "pack.md"), "utf8");
  assert.match(pack, /The last report of the reviewer: `.*round-1\/reviewer\.md`/);
  assert.equal(readFileSync(roundFile(repository, 2, "answers.md"), "utf8"), "1. It is right, because of this.");
});

test("a round whose reports were never recorded gives its number to the next", () => {
  const repository = workWithChange();
  runReview(repository);
  commitFile(repository, "more.txt", "x\n");
  assert.match(runReview(repository), /Round 1 of 3/);
  assert.equal(readRounds(repository, NAME).length, 1);
  assert.equal(readRounds(repository, NAME)[0].head, head(repository));
});

test("once security was reviewed it is reviewed in every later round", () => {
  const repository = workWithChange();
  runReview(repository, { ...NO_OPTIONS, security: true });
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  record(repository, "security-reviewer", "pass");
  commitFile(repository, "fix.txt", "fix\n");
  assert.match(runReview(repository), /honsha:security-reviewer/);
});

test("after three failed rounds the next needs the person's word", () => {
  const repository = workWithChange();
  failRound(repository, "fix-1.txt");
  failRound(repository, "fix-2.txt");
  runReview(repository);
  assert.match(record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong"), /Round 3 failed, and it was the last that you run by yourself/);
  commitFile(repository, "fix-3.txt", "fix\n");
  assert.throws(() => runReview(repository), /3 rounds have failed\. Stop and put it to the person/);
  assert.match(runReview(repository, { ...NO_OPTIONS, extra: true }), /Round 4 of 3/);
});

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

test("a passed review closes the work, also after a commit of the work's file alone, and is written in it", () => {
  const repository = workWithChange();
  failRound(repository, "fix.txt");
  runReview(repository);
  const reviewed = head(repository).slice(0, 7);
  record(repository, "reviewer", "pass", "1. [low] src.txt:1 — a name");
  const file = join(repository, "docs", "work", `${NAME}.md`);
  commitFile(repository, join("docs", "work", `${NAME}.md`), readFileSync(file, "utf8").replace("It is done.\n\n### Deviations", "It is done, and fixed.\n\n### Deviations"));

  workClose(repository, { today: TODAY }, () => {});
  const work = parseWork(readFileSync(file, "utf8"));
  assert.equal(work.header.get("Status"), "closed");
  const section = work.sections.get("Outcome/Review")?.join("\n") ?? "";
  assert.match(section, /- Round 1, on [0-9a-f]{7}: reviewer fail \(1 medium\)/);
  assert.match(section, new RegExp(`- Round 2, on ${reviewed}: reviewer pass \\(1 low\\)`));
  assert.match(section, /What the last round left open, in the reviewers' words:\n\n\*\*reviewer\*\*, findings:\n\n> 1\. \[low\] src\.txt:1 — a name\n/);
  assert.doesNotMatch(section, /> pass|## Findings/);
  assert.match(work.sections.get("Outcome/Verification")?.join("\n") ?? "", /Verified on commit/);
});

test("a review that failed closes only with the person's words, which are written", () => {
  const repository = workWithChange();
  runReview(repository);
  record(repository, "reviewer", "fail", "1. [medium] src.txt:1 — wrong");
  assert.throws(() => workClose(repository, { today: TODAY }, () => {}), /cannot be closed yet/);
  workClose(repository, { today: TODAY, accepted: '"merge it, I fix that next week"' }, () => {});
  const section = parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8")).sections.get("Outcome/Review")?.join("\n") ?? "";
  assert.match(section, /- Accepted by the person though the last round failed \(2026-12-06\): "merge it, I fix that next week"/);
});

test("an acceptance takes a failed review and nothing else", () => {
  const passed = workWithChange();
  runReview(passed);
  record(passed, "reviewer", "pass");
  const shown = capture((log) => assert.throws(() => workClose(passed, { today: TODAY, accepted: "ok" }, log)));
  assert.match(shown, /`--accept` takes a review whose last round failed/);

  const unreviewed = workWithChange();
  const refused = capture((log) => assert.throws(() => workClose(unreviewed, { today: TODAY, accepted: "ok" }, log)));
  assert.match(refused, /the change has not been reviewed/);
});

test("the quick lane closes with no review, and says so", () => {
  const repository = joinedProject();
  workNew(repository, { slug: "add-login", lane: "quick", today: TODAY }, () => {});
  fillWork(repository, NAME);
  workClose(repository, { today: TODAY }, () => {});
  const work = parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8"));
  assert.deepEqual(work.sections.get("Outcome/Review")?.filter((line) => line !== ""), ["None: the quick lane has no review."]);
});
