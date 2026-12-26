import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { spawnSync } from "../../base/programs.ts";
import { projectAt } from "../../base/project.ts";
import { commitFile, isolateGit, temporaryFolder } from "../../base/testing.ts";
import { plainProject } from "./plain-testing.ts";
import { capture, head, keep, record, runReview, timedRounds } from "./review-testing.ts";
import { review, reviewAsk, reviewChecks, reviewRecord } from "./rounds.ts";

isolateGit();

const PASSES = 'node -e "process.exit(0)"';

/**
 * A change whose first round is built, and none of its checks run: the check of the project passes until `fails` is
 * called, and again after `passes`.
 */
function built(profile: object = {}): { repository: string; fails: () => void; passes: () => void } {
  const marker = join(temporaryFolder(), "fails").replaceAll("\\", "/");
  const command = `node -e "if(require('fs').existsSync('${marker}')){console.log('seven');process.exit(1)}"`;
  const { repository } = plainProject({ verify: [command], ...profile });
  capture((log) => reviewAsk(projectAt(repository), log, "Greet.\n\n1. It greets."));
  commitFile(repository, "src.txt", "one\n");
  capture((log) => review(repository, log));
  return { repository, fails: () => writeFileSync(marker, ""), passes: () => rmSync(marker) };
}

/** What `honsha review checks` prints, and the error that it ends with, or an empty text. */
function checks(repository: string): { shown: string; stopped: string } {
  const lines: string[] = [];
  try {
    reviewChecks(repository, (line) => lines.push(line));
  } catch (error) {
    return { shown: lines.join("\n"), stopped: error instanceof Error ? error.message : String(error) };
  }
  return { shown: lines.join("\n"), stopped: "" };
}

const recorded = (repository: string): string => capture((log) => reviewRecord(repository, log));

test("a round whose reviewers pass the change fails where its checks fail, and shows what they printed", () => {
  const { repository, fails } = built();
  fails();
  const ran = checks(repository);
  assert.match(ran.shown, /^failed {3}node -e .+\n {2}seven$/m);
  assert.match(
    ran.shown,
    /The checks failed, and so does round 1, whatever its reviewers answer\. Once the reviewer ended, .+ Then correct in one go everything that fails it, each behaviour with a test that fails without its correction, commit, and run `honsha review` again\.$/,
  );
  assert.match(ran.stopped, /^round 1 does not pass: the project's checks fail on this commit/);
  keep(repository, "reviewer", "pass");
  const shown = recorded(repository);
  assert.match(shown, /^recorded reviewer: pass$/m);
  assert.match(shown, /^The checks failed on the commit that the round read:\n {2}failed {3}node -e .+\n {4}seven$/m);
  assert.match(shown, /^Round 1 failed\. Correct in one go/m);
  assert.doesNotMatch(shown, /passed\. /);
  // The next round reads the change once it is corrected, and not before.
  assert.throws(() => review(repository, () => {}), /round 1 failed, .+`honsha review checks` runs them again$/);
});

test("the round passes only once both ended, whichever is the last, and that one says so", () => {
  const first = built().repository;
  const ran = checks(first);
  assert.match(ran.shown, /The checks of round 1 passed\. Once the reviewer ended, run `honsha review record`\.$/);
  assert.doesNotMatch(ran.shown, /Round 1 passed/);
  keep(first, "reviewer", "pass");
  assert.match(recorded(first), /^Round 1 passed\./m);

  const last = built().repository;
  keep(last, "reviewer", "pass");
  assert.match(recorded(last), /Still to come in round 1: its checks\..+else run it/);
  assert.match(
    capture((log) => review(last, log)),
    /Every reviewer has answered/,
  );
  assert.match(checks(last).shown, /^Round 1 passed\./m);
  assert.match(
    capture((log) => review(last, log)),
    /^The review passed already on this change, in round 1\./,
  );
});

test("checks that failed for a cause outside the change run again on the same round, and nobody reads it anew", () => {
  const { repository, fails, passes } = built();
  fails();
  checks(repository);
  keep(repository, "reviewer", "pass");
  assert.match(recorded(repository), /Round 1 failed/);
  passes();
  const again = checks(repository);
  assert.equal(again.stopped, "");
  assert.match(again.shown, /^Round 1 passed\./m);
  // The round is one and is counted once, and what is kept of it is the reviewers'.
  assert.deepEqual(
    timedRounds(repository).map(({ round, passed }) => [round, passed]),
    [[1, true]],
  );
});

test("a round is kept with its time as its reviewers answered, though its checks are still to end", () => {
  const { repository } = built();
  keep(repository, "reviewer", "pass");
  assert.match(recorded(repository), /Still to come in round 1: its checks/);
  assert.equal(timedRounds(repository).length, 1);
  assert.match(checks(repository).shown, /^Round 1 passed\./m);
  assert.equal(timedRounds(repository).length, 1);
});

test("a reviewer's answer that is recorded while the checks run is counted as they end", () => {
  const start = join(PLUGIN_ROOT, "base", "start.mjs").replaceAll("\\", "/");
  const { repository } = built({ verify: [`node "${start}" cli review record`] });
  keep(repository, "reviewer", "pass");
  assert.match(checks(repository).shown, /^Round 1 passed\./m);
});

test("checks that run already are not started beside themselves, and those that were ended do not stand in the way", () => {
  const start = join(PLUGIN_ROOT, "base", "start.mjs").replaceAll("\\", "/");
  const said = join(temporaryFolder(), "said").replaceAll("\\", "/");
  const other = (words: string): string => `{ node "${start}" cli ${words} >> "${said}" 2>&1 || true; }`;
  const { repository } = built({ verify: [`${other("review checks")}; ${other("review")}`] });
  assert.equal(checks(repository).stopped, "");
  const shown = readFileSync(said, "utf8");
  assert.match(shown, /the checks of this change are running already: wait for their end/);
  assert.match(shown, /^Its checks are running: start none beside them\.$/m);
  assert.doesNotMatch(shown, /Start the checks/);

  // The number of a process that ended.
  const { pid } = spawnSync(process.execPath, ["--version"]);
  const round = /Pack: (.+)\/round-1\/pack\.md$/m.exec(capture((log) => review(repository, log)))?.[1] ?? "";
  assert.ok(!existsSync(join(round, "checks-running")));
  writeFileSync(join(round, "checks-running"), String(pid));
  assert.equal(checks(repository).stopped, "");
});

test("the checks run on the commit that the round read, and on nothing else", () => {
  const { repository } = built();
  writeFileSync(join(repository, "src.txt"), "two\n");
  const other =
    /^round 1 read [0-9a-f]{7}, and this folder holds something else: commit it and run `honsha review` again$/;
  assert.match(checks(repository).stopped, other);
  mustGit(repository, "commit", "--quiet", "--all", "--message", "fix: two");
  assert.match(checks(repository).stopped, other);
  // It has its own round, and one that was never read leaves it its number.
  assert.match(
    capture((log) => review(repository, log)),
    new RegExp(`^Round 1, on commit ${head(repository).slice(0, 7)}`, "m"),
  );
  assert.equal(checks(repository).stopped, "");
});

test("checks that ran while the folder changed say nothing of the round", () => {
  const { repository } = built({ verify: ["echo changed >> src.txt"] });
  assert.match(checks(repository).stopped, /the folder changed while the checks ran, so they say nothing of it/);
  mustGit(repository, "restore", ".");
  keep(repository, "reviewer", "pass");
  assert.match(recorded(repository), /Still to come in round 1: its checks/);
});

test("where no round is open there is nothing to check, and where no module checks a change nothing is waited for", () => {
  const { repository } = plainProject();
  capture((log) => reviewAsk(projectAt(repository), log, "Greet.\n\n1. It greets."));
  assert.match(checks(repository).stopped, /^no round is open: `honsha review` builds the pack first$/);

  const unchecked = plainProject({ verify: [PASSES], modulesOff: ["flow", "guards", "quality"] }).repository;
  capture((log) => reviewAsk(projectAt(unchecked), log, "Greet.\n\n1. It greets."));
  commitFile(unchecked, "src.txt", "one\n");
  assert.doesNotMatch(runReview(unchecked), /honsha review checks/);
  assert.match(record(unchecked, "reviewer", "pass"), /Round 1 passed/);
});

test("a record of the checks that cannot be read stops the round, and says the way out", () => {
  const { repository } = built();
  checks(repository);
  const round = /Pack: (.+)\/pack\.md$/m.exec(capture((log) => review(repository, log)))?.[1] ?? "";
  const file = join(round, "checks.json");
  assert.ok(existsSync(file));
  writeFileSync(file, readFileSync(file, "utf8").slice(0, 9));
  for (const run of [() => recorded(repository), () => capture((log) => review(repository, log))])
    assert.throws(run, /checks\.json is not JSON.*Take it away and run `honsha review checks` again/);
  rmSync(file);
  assert.equal(checks(repository).stopped, "");
});
