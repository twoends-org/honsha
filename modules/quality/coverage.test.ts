import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { workCheck } from "../flow/close.ts";
import { workNew } from "../flow/open.ts";
import { closeOnYes, fillWork } from "../flow/testing.ts";
import { verifyTook } from "./coverage.ts";
import { readRounds } from "../review/state.ts";
import { review } from "../review/rounds.ts";
import { reviewAndCheck } from "../review/testing.ts";
import { test } from "node:test";

isolateGit();

/** When the works of the tests are opened and closed, on this machine's clock. */
const NOW = new Date(2026, 11, 6, 9, 0);
const NAME = "0001-add-login";
const REPORT = "coverage/lcov.info";

/** A check that writes the coverage report as the tests of a project would: here, from a file of the repository. */
const WRITER =
  'import { copyFileSync, mkdirSync } from "node:fs";\nmkdirSync("coverage", { recursive: true });\ncopyFileSync("lcov.txt", "coverage/lcov.info");\n';

const code = (count: number, name = "step"): string =>
  `${Array.from({ length: count }, (_, index) => `${name}${index + 1}();`).join("\n")}\n`;

/** A report that counts the first `counted` lines of each file, with those from `missedFrom` on run by no test. */
function lcov(files: string[], counted: number, missedFrom: number): string {
  return files
    .map((file) => {
      const lines = Array.from({ length: counted }, (_, index) => `DA:${index + 1},${index + 1 < missedFrom ? 1 : 0}`);
      return `SF:${file}\n${lines.join("\n")}\nend_of_record\n`;
    })
    .join("");
}

/**
 * An open work, with its file complete, in a project whose checks write the coverage report: on its branch, each
 * file of `added` is committed.
 */
function measured(
  report: string,
  added: Record<string, string>,
  profile: object = {},
  lane = "quick",
  before: Record<string, string> = {},
): string {
  const repository = joinedProject({ verify: ["node report.mjs"], coverageReport: REPORT, ...profile });
  commitFile(repository, ".gitignore", "coverage/\n");
  commitFile(repository, "report.mjs", WRITER);
  commitFile(repository, "lcov.txt", report);
  for (const [file, text] of Object.entries(before)) commitFile(repository, file, text);
  workNew(repository, { slug: "add-login", lane, now: NOW }, () => {});
  fillWork(repository, NAME);
  for (const [file, text] of Object.entries(added)) commitFile(repository, file, text);
  return repository;
}

function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

test("a work whose added lines the tests run as the profile asks can close, and its file says how many", () => {
  const repository = measured(lcov(["src/a.js"], 10, 10), { "src/a.js": code(12) });
  const said = "the tests run 90% of the 10 lines that the change adds and the coverage report counts";
  assert.match(
    capture((log) => workCheck(repository, log)),
    new RegExp(`^passed {3}coverage: ${said}, and the profile asks for 90%$`, "m"),
  );
  closeOnYes(repository, NOW, () => {});
  const file = readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8");
  assert.match(file, new RegExp(`^- coverage: ${said}, and the profile asks for 90%$`, "m"));
});

test("a file that the report does not name is named by the check and in the work's file, in the quick lane too", () => {
  // The quick lane has no reviewer to read a pack: a new file that no test loads would pass in silence.
  const added = { "src/a.js": code(10), "src/new.js": code(6), "src/odd\u007f.js": code(2), "README.md": "Read.\n" };
  const repository = measured(lcov(["src/a.js"], 10, 11), added);
  const said =
    "the tests run 100% of the 10 lines that the change adds and the coverage report counts, and the profile asks " +
    'for 90%; not in the coverage report, which names other files of their kind: src/new.js, "src/odd\\u007f.js"';
  assert.ok(capture((log) => workCheck(repository, log)).includes(`\npassed   coverage: ${said}\n`));
  closeOnYes(repository, NOW, () => {});
  const file = readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8");
  assert.ok(file.includes(`\n- coverage: ${said}\n`));

  // So is one where the change adds no line that the report counts.
  const none = measured(lcov(["src/a.js"], 10, 11), { "src/new.js": code(6) }, {}, "quick", { "src/a.js": code(10) });
  assert.match(
    capture((log) => workCheck(none, log)),
    /^passed {3}coverage: the change adds no line that the coverage report counts; not in the coverage report, which names other files of their kind: src\/new\.js$/m,
  );
});

test("under the profile's minimum the work does not close, in the quick lane too, and the lines that no test runs are named", () => {
  const repository = measured(lcov(["src/a.js", "src/b.js"], 10, 9), { "src/a.js": code(10), "src/b.js": code(3) });
  assert.throws(
    () => workCheck(repository, () => {}),
    /cannot be closed yet: the tests run 84% of the 13 lines that the change adds and the coverage report counts, and the profile asks for 90% \(`coverageMinimum`\)\. Run by no test: src\/a\.js 9-10\. Add the tests first$/,
  );
});

test("the lines that a change adds under the works' folder are measured as any other", () => {
  const repository = measured(lcov(["docs/work/a.js"], 10, 5), { "docs/work/a.js": code(10) });
  assert.throws(
    () => workCheck(repository, () => {}),
    /cannot be closed yet: the tests run 40% of the 10 lines .*Run by no test: docs\/work\/a\.js 5-10\. Add the tests first$/,
  );
});

test("a file whose name git would quote is measured all the same, and named quoted", () => {
  const repository = measured(lcov(["src/odd\u007f.js"], 10, 9), { "src/odd\u007f.js": code(10) });
  assert.throws(
    () => workCheck(repository, () => {}),
    /the tests run 80% of the 10 lines .*\(`coverageMinimum`\)\. Run by no test: "src\/odd\\u007f\.js" 9-10\. Add the tests first$/,
  );
});

test("a file whose name starts with a space is measured by that name, which the report writes after SF:", () => {
  // Windows drops a space at the end of a file's name, so the one at the start is the one that a real file can hold.
  const repository = measured(lcov([" lead.js"], 10, 9), { " lead.js": code(10) });
  assert.throws(
    () => workCheck(repository, () => {}),
    /the tests run 80% of the 10 lines .*\(`coverageMinimum`\)\. Run by no test: {2}lead\.js 9-10\. Add the tests first$/,
  );
});

test("the added lines are the same whatever form the person's git gives a diff", () => {
  // Each of these changes what `git diff` prints for whoever set it: the names' prefixes, or what lies between hunks.
  const bare = measured(lcov(["src/a.js"], 10, 9), { "src/a.js": code(10) });
  mustGit(bare, "config", "diff.noprefix", "true");
  assert.throws(() => workCheck(bare, () => {}), /the tests run 80% of the 10 lines/);

  const changed = code(10).replace("step2();", "other2();").replace("step5();", "other5();");
  const near = measured(lcov(["src/a.js"], 10, 5), { "src/a.js": changed }, {}, "quick", { "src/a.js": code(10) });
  mustGit(near, "config", "diff.interHunkContext", "3");
  assert.throws(() => workCheck(near, () => {}), /the tests run 50% of the 2 lines/);
});

test("the minimum is the profile's own", () => {
  const repository = measured(lcov(["src/a.js"], 10, 9), { "src/a.js": code(10) }, { coverageMinimum: 80 });
  assert.match(
    capture((log) => workCheck(repository, log)),
    /^passed {3}coverage: the tests run 80% of the 10 lines .* the profile asks for 80%$/m,
  );
});

test("a change that adds no line that the report counts has nothing to cover", () => {
  const repository = measured(lcov(["src/a.js"], 10, 1), { "README.md": "Read me.\n" });
  assert.match(
    capture((log) => workCheck(repository, log)),
    /^passed {3}coverage: the change adds no line that the coverage report counts$/m,
  );
});

test("a report that holds no record of LCOV, as one in another format or an empty one, stops the check and the review", () => {
  const cobertura =
    '<?xml version="1.0" ?>\n<coverage line-rate="1" version="7.6">\n  <packages>\n    <package name="src">\n      <classes>\n' +
    '        <class name="a.js" filename="src/a.js" line-rate="1">\n          <lines>\n            <line number="1" hits="1"/>\n' +
    "          </lines>\n        </class>\n      </classes>\n    </package>\n  </packages>\n</coverage>\n";
  const said =
    "coverage/lcov.info, which the profile names as the coverage report (`coverageReport`), holds no record of LCOV, whose line `SF:` names a file and whose lines `DA:` count its lines: a report in another format counts nothing here. Have the command that runs the tests write it in LCOV";
  for (const report of [cobertura, ""]) {
    const quick = measured(report, { "src/a.js": code(10) });
    assert.throws(() => workCheck(quick, () => {}), { message: `the work cannot be closed yet: ${said}` });
    const standard = measured(report, { "src/a.js": code(10) }, {}, "standard");
    assert.throws(() => reviewAndCheck(standard, () => {}), { message: `round 1 does not pass: ${said}` });
    assert.equal(readRounds(standard, NAME)[0]?.checks?.problem, said);
  }
});

test("only the report that the checks just wrote counts: one of an earlier run is removed first", () => {
  const repository = measured(lcov(["src/a.js"], 10, 11), { "src/a.js": code(10) }, { verify: ["node --version"] });
  mkdirSync(join(repository, "coverage"));
  writeFileSync(join(repository, REPORT), lcov(["src/a.js"], 10, 11));
  assert.throws(
    () => workCheck(repository, () => {}),
    /cannot be closed yet: no command of `verify` wrote coverage\/lcov\.info, which the profile names as the coverage report/,
  );
});

test("a report that git does not ignore is refused before anything is removed", () => {
  const repository = measured(lcov(["src/a.js"], 10, 11), { "src/a.js": code(10), ".gitignore": "other/\n" });
  assert.throws(() => workCheck(repository, () => {}), /coverage\/lcov\.info, .* is not ignored by git/);
  // Before anyone reads the change, too.
  const read = measured(lcov(["src/a.js"], 10, 11), { "src/a.js": code(10), ".gitignore": "other/\n" }, {}, "standard");
  assert.throws(() => review(read, () => {}), /coverage\/lcov\.info, .* is not ignored by git/);
  assert.deepEqual(readRounds(read, NAME), []);
});

test("a round does not pass under the minimum, and what no test runs is said to whoever runs the checks", () => {
  const short = measured(lcov(["src/a.js"], 10, 5), { "src/a.js": code(10) }, {}, "standard");
  assert.throws(
    () => reviewAndCheck(short, () => {}),
    /round 1 does not pass: the tests run 40% of the 10 lines .*Run by no test: src\/a\.js 5-10\. Add the tests first$/,
  );

  const added = { "src/a.js": code(10), "src/b.js": code(6), "README.md": "Read me.\n" };
  const repository = measured(lcov(["src/a.js"], 10, 10), added, {}, "standard");
  const shown = capture((log) => reviewAndCheck(repository, log));
  // A file of a kind that the report knows and does not name is said; one of another kind is no code to it.
  assert.match(
    shown,
    /^passed {3}coverage: the tests run 90% of the 10 lines that the change adds and the coverage report counts, and the profile asks for 90%; not in the coverage report, which names other files of their kind: src\/b\.js\nrun by no test: src\/a\.js 10$/m,
  );
  // The reviewers are told what is measured while they read.
  const pack = readFileSync(join(repository, ".git", "honsha", "review", NAME, "round-1", "pack.md"), "utf8");
  assert.match(
    pack,
    /^ {2}- coverage: the tests run 90% of the lines that the change adds, in the files that a test loads: one that none loads is counted nowhere$/m,
  );
});

test("a file whose name holds a control character is named quoted, run by no test or not in the report", () => {
  const added = { "src/odd\u007f.js": code(10), "src/new\u007f.js": code(6) };
  const repository = measured(lcov(["src/odd\u007f.js"], 10, 10), added, {}, "standard");
  const shown = capture((log) => reviewAndCheck(repository, log));
  assert.match(shown, /^run by no test: "src\/odd\\u007f\.js" 10$/m);
  assert.match(shown, /; not in the coverage report, which names other files of their kind: "src\/new\\u007f\.js"$/m);
});

test("a profile that names no coverage report has nothing measured", () => {
  const plain = joinedProject();
  workNew(plain, { slug: "add-login", lane: "standard", now: NOW }, () => {});
  fillWork(plain, NAME);
  commitFile(plain, "src/a.js", code(10));
  assert.doesNotMatch(
    capture((log) => reviewAndCheck(plain, log)),
    /coverage/,
  );
  assert.doesNotMatch(
    readFileSync(join(plain, ".git", "honsha", "review", NAME, "round-1", "pack.md"), "utf8"),
    /coverage/,
  );
});

test("the time that the checks took is written in minutes and seconds", () => {
  assert.equal(verifyTook(552_400), "`verify` took 9m 12s, on the machine that ran it");
  assert.equal(verifyTook(59_600), "`verify` took 1m 0s, on the machine that ran it");
  assert.equal(verifyTook(300), "`verify` took 0m 0s, on the machine that ran it");
});
