import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { commitFile, fillWork, isolateGit, joinedProject } from "../lib/testing.ts";
import { review } from "./review.ts";
import { workCheck, workClose, workNew } from "./work.ts";

isolateGit();

const TODAY = "2026-12-06";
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
function measured(report: string, added: Record<string, string>, profile: object = {}, lane = "quick"): string {
  const repository = joinedProject({ verify: ["node report.mjs"], coverageReport: REPORT, ...profile });
  commitFile(repository, ".gitignore", "coverage/\n");
  commitFile(repository, "report.mjs", WRITER);
  commitFile(repository, "lcov.txt", report);
  workNew(repository, { slug: "add-login", lane, today: TODAY }, () => {});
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
  workClose(repository, TODAY, () => {});
  const file = readFileSync(join(repository, "docs", "work", `${NAME}.md`), "utf8");
  assert.match(file, new RegExp(`^- coverage: ${said}, and the profile asks for 90%$`, "m"));
});

test("under the profile's minimum the work does not close, in the quick lane too, and the lines that no test runs are named", () => {
  const repository = measured(lcov(["src/a.js", "src/b.js"], 10, 9), { "src/a.js": code(10), "src/b.js": code(3) });
  assert.throws(
    () => workCheck(repository, () => {}),
    /cannot be closed yet: the tests run 84% of the 13 lines that the change adds and the coverage report counts, and the profile asks for 90% \(`coverageMinimum`\)\. Run by no test: src\/a\.js 9-10$/,
  );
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
});

test("a review does not start under the minimum, and its pack says what was measured", () => {
  const profile = { duplicates: ["src"] };
  const short = measured(lcov(["src/a.js"], 10, 5), { "src/a.js": code(10) }, profile, "standard");
  assert.throws(
    () => review(short, () => {}),
    /the tests run 40% of the 10 lines .*Run by no test: src\/a\.js 5-10\. Add the tests first$/,
  );

  const added = { "src/a.js": code(10), "src/b.js": `fresh();\n${code(6)}`, "docs/notes.js": code(6) };
  const repository = measured(lcov(["src/a.js"], 10, 10), added, profile, "standard");
  const shown = capture((log) => review(repository, log));
  assert.match(shown, /^passed {3}coverage: the tests run 90% of the 10 lines/m);
  assert.match(shown, /^duplicate: src\/a\.js 1-6 is also src\/b\.js 2-7$/m);
  const pack = readFileSync(join(repository, ".git", "honsha", "review", NAME, "round-1", "pack.md"), "utf8");
  assert.match(
    pack,
    /^- The lines that the change adds, as they were measured when the pack was built:\n {2}- coverage: the tests run 90% of the 10 lines that the change adds and the coverage report counts, and the profile asks for 90%\n {2}- run by no test: src\/a\.js 10\n {2}- not in the coverage report, which names other files of their kind: docs\/notes\.js, src\/b\.js\. .*\n {2}- duplicates under src, rows of 6 lines or more that the change adds and that are written elsewhere too:\n {2}- duplicate: src\/a\.js 1-6 is also src\/b\.js 2-7$/m,
  );
  // Only what is under the profile's paths is read for duplicates.
  assert.doesNotMatch(pack, /duplicate: docs\/notes\.js/);
});

test("a change with no duplicate says so to the reviewers, and a profile that asks for no measure says nothing", () => {
  const profile = { duplicates: ["src"] };
  const repository = measured(lcov(["src/a.js"], 10, 11), { "src/a.js": code(10) }, profile, "standard");
  assert.match(
    capture((log) => review(repository, log)),
    /^duplicates: none under src, rows of 6 lines or more that the change adds and that are written elsewhere too$/m,
  );

  const plain = joinedProject();
  workNew(plain, { slug: "add-login", lane: "standard", today: TODAY }, () => {});
  fillWork(plain, NAME);
  commitFile(plain, "src/a.js", code(10));
  assert.doesNotMatch(
    capture((log) => review(plain, log)),
    /coverage|duplicate/,
  );
  assert.doesNotMatch(
    readFileSync(join(plain, ".git", "honsha", "review", NAME, "round-1", "pack.md"), "utf8"),
    /as they were measured/,
  );
});
