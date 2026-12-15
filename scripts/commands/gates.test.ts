import assert from "node:assert/strict";
import { readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { noteHeard, personWrote, projectAt } from "../lib/project.ts";
import {
  commitFile,
  fillWork,
  isolateGit,
  joinedProject,
  madeUpToken,
  mustGit,
  temporaryFolder,
  withGitleaks,
} from "../lib/testing.ts";
import { addLine, platformTurn, sessionTranscript } from "../lib/transcript-testing.ts";
import { runVerify } from "../lib/verify.ts";
import { parseWork } from "../lib/work.ts";
import { changedSince, passGates } from "./gates.ts";
import { readRounds, review, reviewRecord } from "./review.ts";
import type { Scan } from "./scans.ts";
import { workCheck, workClose, workNew } from "./work.ts";

isolateGit();

const TODAY = "2026-12-06";
/** When the works of the tests are opened and closed: the morning of `TODAY`, on this machine's clock. */
const NOW = new Date(2026, 11, 6, 9, 0);
const NAME = "0001-add-login";
const REPORT = "coverage/lcov.info";

/** A check that writes the coverage report as the tests of a project would: here, from a file of the repository. */
const WRITER =
  'import { copyFileSync, mkdirSync } from "node:fs";\nmkdirSync("coverage", { recursive: true });\ncopyFileSync("lcov.txt", "coverage/lcov.info");\n';
const FAILS = 'node -e "process.exit(1)"';

const SCANNED = { what: "dependencies", scanner: "osv-scanner" };
const clean: Scan = () => ({
  ...SCANNED,
  state: "clean",
  detail: "no dependency with a known vulnerability",
  log: null,
});
const failed: Scan = () => ({ ...SCANNED, state: "failed", detail: "it ended with code 127", log: "C:/x/osv.log" });
const never: Scan = () => {
  throw new Error("the dependencies were scanned");
};

/**
 * An open work, its file complete, in a project whose checks write the coverage report: on its branch a file of code
 * that the tests run in full and, outside the quick lane, which cannot close a change of the dependencies, a manifest
 * that the scan given by the test reads.
 */
function gated(lane = "standard", verify = ["node report.mjs"]): string {
  const repository = joinedProject({ verify, coverageReport: REPORT });
  commitFile(repository, ".gitignore", "coverage/\n");
  commitFile(repository, "report.mjs", WRITER);
  commitFile(repository, "lcov.txt", "SF:src/a.js\nDA:1,1\nDA:2,1\nend_of_record\n");
  workNew(repository, { slug: "add-login", lane, now: NOW }, () => {});
  fillWork(repository, NAME);
  commitFile(repository, "src/a.js", "one();\ntwo();\n");
  if (lane !== "quick") commitFile(repository, "package.json", "{}\n");
  return repository;
}

/** What a command printed, and the message of the error that stopped it, or null where none did. */
function outcome(run: (log: (line: string) => void) => void): { shown: string; stopped: string | null } {
  const lines: string[] = [];
  try {
    run((line) => lines.push(line));
    return { shown: lines.join("\n"), stopped: null };
  } catch (error) {
    return { shown: lines.join("\n"), stopped: error instanceof Error ? error.message : String(error) };
  }
}

/** The gates that a command said that the change passed, in the order that it said them. */
function passed(shown: string): string[] {
  const gates: [RegExp, string][] = [
    [/^(passed {3}|skipped {2})gitleaks/, "secrets"],
    [/^(passed {3}|skipped {2})osv-scanner/, "dependencies"],
    [/^passed {3}node /, "checks"],
    [/^passed {3}coverage: /, "coverage"],
  ];
  return shown.split("\n").flatMap((line) => gates.filter(([pattern]) => pattern.test(line)).map(([, gate]) => gate));
}

/** Records a passing report of every reviewer of the last round. */
function passRound(repository: string): void {
  const round = readRounds(repository, NAME).at(-1);
  const head = mustGit(repository, "rev-parse", "HEAD").slice(0, 10);
  for (const reviewer of round?.reviewers ?? [])
    reviewRecord(repository, reviewer, `pass ${head}\n\n## Findings\n\nnone\n`, () => {});
}

const ORDER = ["secrets", "dependencies", "checks", "coverage"];

test("the gates read from the change's base the files that it touches: no caller hands them a list", () => {
  const repository = gated();
  const project = projectAt(repository);
  const base = mustGit(repository, "merge-base", project.profile.defaultBranch, "HEAD");
  for (const step of ["review", "close"] as const) {
    const run = outcome((log) => passGates(project, step, { work: NAME, base }, log, clean));
    assert.equal(run.stopped, null, run.shown);
    assert.deepEqual(passed(run.shown), ORDER, step);
  }

  // A change that touches no file that names dependencies is not scanned for them, as before.
  const untouched = gated("quick");
  const quick = projectAt(untouched);
  const from = mustGit(untouched, "merge-base", quick.profile.defaultBranch, "HEAD");
  const run = outcome((log) => passGates(quick, "close", { work: NAME, base: from }, log, never));
  assert.equal(run.stopped, null, run.shown);
  assert.deepEqual(passed(run.shown), ["secrets", "checks", "coverage"]);
});

test("a file under the works' folder is read by the gates as any other, and the work's own file is not", () => {
  const repository = gated("quick");
  commitFile(repository, "docs/work/sub/package.json", "{}\n");
  const project = projectAt(repository);
  const base = mustGit(repository, "merge-base", project.profile.defaultBranch, "HEAD");
  assert.deepEqual(changedSince(repository, NAME, base, "HEAD"), ["docs/work/sub/package.json", "src/a.js"]);
  const run = outcome((log) => passGates(project, "close", { work: NAME, base }, log, clean));
  assert.equal(run.stopped, null, run.shown);
  assert.deepEqual(passed(run.shown), ORDER);
});

test("a file's name is read as git holds it, a space at its start, a double quote, a backslash or a tab in it included", () => {
  const repository = gated();
  const project = projectAt(repository);
  const base = mustGit(repository, "merge-base", project.profile.defaultBranch, "HEAD");
  // No file of such a name can be made on every system, nor taken into the index where git guards NTFS names, so the
  // commit is made of what git already holds, with that guard off.
  const blob = mustGit(repository, "rev-parse", "HEAD:package.json");
  const odd = [" space/yarn.lock", 'we"ird/package-lock.json', "back\\slash/pnpm-lock.yaml", "tab\there/yarn.lock"];
  const unguarded = ["-c", "core.protectNTFS=false"];
  for (const path of odd)
    mustGit(repository, ...unguarded, "update-index", "--add", "--cacheinfo", `100644,${blob},${path}`);
  mustGit(repository, ...unguarded, "commit", "--message", "chore: add the lockfiles of odd folders");
  const changed = changedSince(repository, NAME, base, "HEAD");
  for (const path of odd) assert.ok(changed.includes(path), `${path} is not in ${JSON.stringify(changed)}`);
});

test(
  "the scan for secrets reads the commits after the base that the gates are given: a token that origin's main brought in is not the work's",
  withGitleaks,
  () => {
    const repository = gated("quick");
    // The person merges on the host a commit that holds a token, the last fetch sees it, and the work brings it in.
    mustGit(repository, "switch", "--quiet", "--detach", "main");
    commitFile(repository, "host/settings.txt", `${madeUpToken()}\n`);
    const merged = mustGit(repository, "rev-parse", "HEAD");
    mustGit(repository, "update-ref", "refs/remotes/origin/main", merged);
    mustGit(repository, "switch", "--quiet", `work/${NAME}`);
    mustGit(repository, "merge", "--quiet", "--no-edit", merged);
    const run = outcome((log) => passGates(projectAt(repository), "close", { work: NAME, base: merged }, log, clean));
    assert.equal(run.stopped, null, run.shown);
    assert.match(run.shown, /^passed {3}gitleaks: no secret in the work's commits/m);
  },
);

test("a review and a check pass the gates in one order: secrets, dependencies, the project's checks, coverage", () => {
  const repository = gated();
  const reviewed = outcome((log) => review(repository, log, clean));
  assert.equal(reviewed.stopped, null, reviewed.shown);
  assert.deepEqual(passed(reviewed.shown), ORDER);
  passRound(repository);
  const checked = outcome((log) => workCheck(repository, log, clean));
  assert.equal(checked.stopped, null, checked.shown);
  assert.deepEqual(passed(checked.shown), ORDER);
});

test("the first gate that fails stops a review and a check in the same words, and no gate after it runs", () => {
  const repository = gated();
  const reviewed = outcome((log) => review(repository, log, failed));
  const said = /^the change cannot be reviewed yet: (osv-scanner did not run to its end .+)$/s.exec(
    reviewed.stopped ?? "",
  );
  assert.ok(said !== null, reviewed.stopped ?? "the review was not stopped");
  assert.deepEqual(passed(reviewed.shown), ["secrets"]);
  assert.deepEqual(readRounds(repository, NAME), []);

  // What the database knows of a dependency changes with no commit: the check before the close scans them again.
  review(repository, () => {}, clean);
  passRound(repository);
  const checked = outcome((log) => workCheck(repository, log, failed));
  assert.equal(checked.stopped, `the work cannot be closed yet: ${said[1]}`);
  assert.deepEqual(passed(checked.shown), ["secrets"]);
});

/**
 * A check of the project's that fails once a file outside the repository is there, so that it fails on the same
 * commit where it passed: the file, and the command of `verify`.
 */
function markedFailure(): { marker: string; command: string } {
  const marker = join(temporaryFolder(), "fails").replaceAll("\\", "/");
  return { marker, command: `node -e "process.exit(require('node:fs').existsSync('${marker}') ? 1 : 0)"` };
}

test("a close on the commit that the check passed and the person answered runs no gate, and writes what the check verified", () => {
  const { marker, command: failsOnceMarked } = markedFailure();
  const repository = gated("standard", ["node report.mjs", failsOnceMarked]);
  review(repository, () => {}, clean);
  passRound(repository);
  const checked = outcome((log) => workCheck(repository, log, clean));
  assert.equal(checked.stopped, null, checked.shown);
  assert.deepEqual(passed(checked.shown), ["secrets", "dependencies", "checks", "checks", "coverage"]);
  const commit = mustGit(repository, "rev-parse", "--short", "HEAD");

  personWrote(repository);
  writeFileSync(marker, "");
  assert.equal(runVerify(repository, [failsOnceMarked], () => {}).passed, false);
  const closed = outcome((log) => workClose(repository, NOW, log, never));
  assert.equal(closed.stopped, null, closed.shown);
  assert.deepEqual(passed(closed.shown), []);
  const work = parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8"));
  assert.equal(work.header.get("Status"), "closed");
  const verification = work.sections.get("Outcome/Verification")?.join("\n") ?? "";
  assert.ok(verification.includes(`- \`${failsOnceMarked}\`: passed`), verification);
  assert.match(verification, /^- `node report\.mjs`: passed$/m);
  assert.match(verification, /^- gitleaks: /m);
  assert.match(verification, /^- osv-scanner: no dependency with a known vulnerability$/m);
  assert.match(verification, /^- coverage: the tests run 100% of the 2 lines/m);
  assert.match(
    verification,
    new RegExp(
      `^Verified on commit ${commit} by \`honsha work check\`, and closed on ${TODAY} by \`honsha work close\`\\.$`,
      "m",
    ),
  );
});

test("a check that fails on the commit where an earlier one passed leaves the close nothing to take", () => {
  const { marker, command } = markedFailure();
  const repository = gated("standard", ["node report.mjs", command]);
  review(repository, () => {}, clean);
  passRound(repository);
  const passing = outcome((log) => workCheck(repository, log, clean));
  assert.equal(passing.stopped, null, passing.shown);

  writeFileSync(marker, "");
  const failing = outcome((log) => workCheck(repository, log, clean));
  assert.match(failing.stopped ?? "", /^the work cannot be closed yet: the project's checks fail on this commit/);
  // The person writes after the check that failed: their message is no word on the commit, and the close waits.
  personWrote(repository);
  const closed = outcome((log) => workClose(repository, NOW, log, never));
  assert.match(
    closed.stopped ?? "",
    /^the close waits for the person: they have not written since this commit was ready/,
  );
  assert.equal(
    parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8")).header.get("Status"),
    "open",
  );
});

test("a check that fails after the person answered on its commit leaves the close nothing to take", () => {
  const { marker, command } = markedFailure();
  const repository = gated("standard", ["node report.mjs", command]);
  review(repository, () => {}, clean);
  passRound(repository);
  const passing = outcome((log) => workCheck(repository, log, clean));
  assert.equal(passing.stopped, null, passing.shown);
  // The person answers on the commit that the check passed: their word stands on it, with what the check verified.
  personWrote(repository);

  writeFileSync(marker, "");
  const failing = outcome((log) => workCheck(repository, log, clean));
  assert.match(failing.stopped ?? "", /^the work cannot be closed yet: the project's checks fail on this commit/);
  // The check that failed took their word away with it: the close waits for a check that passes, and their word.
  const closed = outcome((log) => workClose(repository, NOW, log, never));
  assert.match(
    closed.stopped ?? "",
    /^the close waits for the person: they have not written since this commit was ready/,
  );
  assert.equal(
    parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8")).header.get("Status"),
    "open",
  );
});

test("a prompt that the session scheduled, or the brief that started it, is no word of the person's: the close waits for theirs", () => {
  const repository = gated("quick");
  const checked = outcome((log) => workCheck(repository, log, never));
  assert.equal(checked.stopped, null, checked.shown);
  // Each comes after the check; the hook of the message notes it, and the platform writes its line after.
  const transcript = sessionTranscript([]);
  for (const [id, turn] of [
    ["0b7f4c1e-0001", "scheduled"],
    ["0b7f4c1e-0002", "host_synthetic"],
  ] as const) {
    noteHeard(repository, { prompt: id, transcript, from: statSync(transcript).size });
    addLine(transcript, platformTurn(id, turn, "go on, and close the work"));
    const closed = outcome((log) => workClose(repository, NOW, log, never));
    assert.match(
      closed.stopped ?? "",
      /^the close waits for the person: they have not written since this commit was ready/,
      turn,
    );
  }
  assert.equal(
    parseWork(readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8")).header.get("Status"),
    "open",
  );
});

test("the project's checks that fail stop a review and a check in the same words, before the coverage", () => {
  const said = "the project's checks fail on this commit. Correct the change until they pass";
  const reviewed = outcome((log) => review(gated("standard", [FAILS]), log, clean));
  assert.equal(reviewed.stopped, `the change cannot be reviewed yet: ${said}`);
  assert.deepEqual(passed(reviewed.shown), ["secrets", "dependencies"]);
  const checked = outcome((log) => workCheck(gated("quick", [FAILS]), log, clean));
  assert.equal(checked.stopped, `the work cannot be closed yet: ${said}`);
  assert.deepEqual(passed(checked.shown), ["secrets"]);
});
