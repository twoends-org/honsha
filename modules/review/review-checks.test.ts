import assert from "node:assert/strict";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { keeperOf } from "../../base/keeper.ts";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { spawnSync } from "../../base/programs.ts";
import { projectAt } from "../../base/project.ts";
import { commitFile, isolateGit, temporaryFolder } from "../../base/testing.ts";
import { plainProject } from "./plain-testing.ts";
import { times } from "../../base/times.ts";
import { capture, head, keep, record, runReview, timedRounds } from "./review-testing.ts";
import { review, reviewAsk, reviewChecks, reviewRecord } from "./rounds.ts";
import { checksRunning, readRounds, writeChecks } from "./state.ts";

isolateGit();

const PASSES = 'node -e "process.exit(0)"';

/**
 * The first round is built and none of its checks has run: they pass until `fails` is called, and again after `passes`.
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

const start = join(PLUGIN_ROOT, "base", "start.mjs").replaceAll("\\", "/");
const projectName = (repository: string): string =>
  keeperOf(projectAt(repository)).open(projectAt(repository))?.name ?? "";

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
  assert.match(
    shown,
    /^Round 1 failed\. Correct in one go .+\nBefore anyone reads the next round, look again at your corrections alone: /m,
  );
  assert.doesNotMatch(shown, /passed\. /);
  assert.throws(() => review(repository, () => {}), /round 1 failed, .+`honsha review checks` runs them again$/);
});

test("the checks that make the third round in a row fail stop the author too", () => {
  const { repository, fails } = built();
  for (const file of ["a.txt", "b.txt"]) {
    keep(repository, "reviewer", "fail");
    recorded(repository);
    commitFile(repository, file, "fix\n");
    capture((log) => review(repository, log));
  }
  fails();
  const { shown } = checks(repository);
  assert.match(shown, /so does round 3, .+ run `honsha review record`\. It says what comes next\.$/);
  keep(repository, "reviewer", "pass");
  assert.match(recorded(repository), /^3 rounds in a row have failed\. Stop here/m);
  assert.match(checks(repository).shown, /^3 rounds in a row have failed\. Stop here/m);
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
  assert.match(recorded(last), /Round 1 waits for its checks\. Where .+ is not running, run it/);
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
  // Counted once, and as passed: what is kept is how the reviewers ended, and not the checks.
  assert.deepEqual(
    timedRounds(repository).map(({ round, passed }) => [round, passed]),
    [[1, true]],
  );
});

test("a round is kept with its time as its reviewers answered, though its checks are still to end", () => {
  const { repository } = built();
  keep(repository, "reviewer", "pass");
  assert.match(recorded(repository), /Round 1 waits for its checks/);
  assert.equal(timedRounds(repository).length, 1);
  assert.match(checks(repository).shown, /^Round 1 passed\./m);
  assert.equal(timedRounds(repository).length, 1);
});

test("a reviewer's answer that is recorded while the checks run is counted as they end", () => {
  const { repository } = built({ verify: [`node "${start}" cli review record`] });
  keep(repository, "reviewer", "pass");
  assert.match(checks(repository).shown, /^Round 1 passed\./m);
});

test("a round that its reviewers failed waits for no check, starts none, and leaves them to the next", () => {
  // Long enough for a stop to end them, as the one of the round before must not.
  const { repository } = built({ verify: ["sleep 2"] });
  keep(repository, "reviewer", "fail");
  const shown = recorded(repository);
  assert.doesNotMatch(shown, /waits for its checks/);
  assert.match(
    shown,
    /^Its checks did not end, and nobody waits for them: the next round runs its own\.\nRound 1 failed\. Correct/m,
  );
  assert.match(
    checks(repository).stopped,
    /^round 1 failed by what its reviewers found, .+, then run `honsha review` again, whose round has its own$/,
  );
  assert.throws(
    () => review(repository, () => {}),
    /^Error: round 1 failed, and neither the change nor what is asked of it is different: .+, then run this again$/,
  );
  assert.throws(() => reviewRecord(repository, () => {}), /round 1 is recorded already/);
  commitFile(repository, "src.txt", "two\n");
  assert.match(
    capture((log) => review(repository, log)),
    /^Round 2, .+\n\nStart the checks in the background first/m,
  );
  assert.match(checks(repository).shown, /The checks of round 2 passed/);
});

test("checks that failed before their round did are said with what the reviewers found, and are not run again", () => {
  const { repository, fails } = built();
  fails();
  checks(repository);
  keep(repository, "reviewer", "fail");
  assert.match(recorded(repository), /^The checks failed on the commit that the round read:\n {2}failed {3}node/m);
  assert.throws(() => review(repository, () => {}), /then run this again$/);
  assert.match(checks(repository).stopped, /^round 1 failed by what its reviewers found/);
});

test("checks that run while the reviewers fail their round are stopped, and are kept as no run", () => {
  // The first command records the answer, as the session does beside the checks.
  const { repository } = built({ verify: [`node "${start}" cli review record; sleep 60`, PASSES] });
  keep(repository, "reviewer", "fail");
  const began = Date.now();
  const { shown, stopped } = checks(repository);
  assert.ok(Date.now() - began < 40_000);
  assert.equal(stopped, "");
  assert.equal(
    shown,
    "Round 1 failed by what its reviewers found, so its checks were stopped: `honsha review record` said what comes next.",
  );
  const [round] = readRounds(repository, projectName(repository));
  assert.deepEqual([round?.checks, Object.keys(round?.reports ?? {})], [null, ["reviewer"]]);
  assert.doesNotMatch(
    capture((log) => times(repository, log)),
    /"what":"checks"/,
  );
  assert.ok(!existsSync(join(repository, ".git", "honsha", "passed-verify.json")));
});

test("checks go on while a reviewer is still to answer, whatever another one found", () => {
  const { repository } = built({
    verify: [`node "${start}" cli review record; sleep 3`],
    sensitivePaths: ["src.txt"],
  });
  keep(repository, "reviewer", "fail");
  assert.match(checks(repository).shown, /The checks of round 1 passed\. Once the security-reviewer ended/);
});

test("checks that fail while they are waited for are said with what the reviewers found", () => {
  const { repository } = built();
  keep(repository, "reviewer", "fail");
  const name = projectName(repository);
  const running = join(repository, ".git", "honsha", "review", name, "checks-running");
  writeFileSync(running, String(process.pid));
  const wait = (ms: number): number => {
    writeChecks(repository, name, 1, { problem: "a check failed", said: ["failed   it"] });
    rmSync(running);
    return ms;
  };
  const shown = capture((log) => reviewRecord(repository, log, wait));
  assert.match(shown, /^The checks failed on the commit that the round read:\n {2}failed {3}it\n {2}a check failed$/m);
  assert.doesNotMatch(shown, /still running/);
});

test("checks that do not end in time are said to be running still, so that no file is changed under them", () => {
  const { repository } = built();
  keep(repository, "reviewer", "fail");
  const name = projectName(repository);
  // This process stands for the one that runs them.
  writeFileSync(join(repository, ".git", "honsha", "review", name, "checks-running"), String(process.pid));
  let waited = 0;
  const wait = (ms: number): number => {
    waited += ms;
    return ms;
  };
  const shown = capture((log) => reviewRecord(repository, log, wait));
  assert.equal(waited, 20_000);
  assert.ok(checksRunning(repository, name));
  assert.match(
    shown,
    /^warning {2}the checks of this round are still running: change no file until `honsha review checks` has ended$/m,
  );
  assert.match(shown, /^Round 1 failed\. Once `honsha review checks` has ended, and no sooner, correct in one go/m);
  assert.doesNotMatch(shown, /nobody waits for them/);
});

test("checks that run already are not started beside themselves, and those that were ended do not stand in the way", () => {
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
  // A round that nobody read leaves its number to the next.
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
  assert.match(recorded(repository), /Round 1 waits for its checks/);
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
