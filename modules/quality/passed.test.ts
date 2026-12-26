import assert from "node:assert/strict";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { mustGit } from "../../base/git.ts";
import { PLUGIN_ROOT } from "../../base/paths.ts";
import { spawnSync } from "../../base/programs.ts";
import { projectAt } from "../../base/project.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../../base/testing.ts";
import { times } from "../../base/times.ts";
import { checksGate, endGate } from "./coverage.ts";

isolateGit();

const REPORT = "coverage/lcov.info";

/** A project whose one check writes the coverage report, and a line in a file outside the repository at each run. */
function project(): { repository: string; ran: () => number; checks: () => string | null } {
  const outside = join(temporaryFolder(), "ran").replaceAll("\\", "/");
  writeFileSync(outside, "");
  const check = `echo x >> "${outside}" && test ! -e .git/fails && mkdir -p coverage && echo SF:a > ${REPORT}`;
  const repository = joinedProject({ verify: [check], coverageReport: REPORT });
  commitFile(repository, ".gitignore", "coverage/\n");
  return {
    repository,
    ran: () => readFileSync(outside, "utf8").split("\n").length - 1,
    checks: () => checksGate(projectAt(repository), () => {}).problem,
  };
}

const kept = (repository: string): string => join(repository, ".git", "honsha", "passed-verify.json");

test("checks that passed are not run again on the same files, whatever the commit, and their report is back in its place", () => {
  const { repository, ran, checks } = project();
  assert.equal(checks(), null);
  writeFileSync(join(repository, REPORT), "SF:of-another-run\n");
  mustGit(repository, "commit", "--quiet", "--allow-empty", "--message", "the same files");
  assert.equal(checks(), null);
  assert.equal(ran(), 1);
  assert.equal(readFileSync(join(repository, REPORT), "utf8"), "SF:a\n");
  rmSync(join(repository, "coverage"), { recursive: true });
  assert.equal(checks(), null);
  assert.equal(ran(), 1);
  assert.equal(readFileSync(join(repository, REPORT), "utf8"), "SF:a\n");
});

test("`honsha verify` keeps how long the checks took, whether they passed or not", () => {
  const { repository } = project();
  const verify = (): number | null =>
    spawnSync(process.execPath, [join(PLUGIN_ROOT, "base", "cli.ts"), "verify"], { cwd: repository }).status;
  assert.equal(verify(), 0);
  writeFileSync(join(repository, ".git", "fails"), "");
  assert.notEqual(verify(), 0);
  const said: string[] = [];
  times(repository, (line) => said.push(line));
  assert.deepEqual(
    said.map((line) => /"key":"verify".*"passed":(true|false),"reused":false/.exec(line)?.[1]),
    ["true", "false"],
  );
});

test("other files, other commands and another system each have the checks run", () => {
  const { repository, ran, checks } = project();
  checks();
  commitFile(repository, "src.txt", "one\n");
  checks();
  assert.equal(ran(), 2);

  const record = JSON.parse(readFileSync(kept(repository), "utf8"));
  for (const [index, other] of [{ platform: "plan9 x64" }, { commands: ["true"] }, { reportAt: "" }].entries()) {
    writeFileSync(kept(repository), JSON.stringify({ ...record, ...other }));
    assert.equal(checks(), null);
    assert.equal(ran(), 3 + index);
  }
});

test("checks that failed are never taken, and neither is what passed before they did", () => {
  const { repository, ran, checks } = project();
  const fails = join(repository, ".git", "fails");
  writeFileSync(fails, "");
  assert.match(checks() ?? "", /the project's checks fail on this commit/);
  assert.match(checks() ?? "", /the project's checks fail on this commit/);
  assert.equal(ran(), 2);
  rmSync(fails);
  checks();
  commitFile(repository, "src.txt", "one\n");
  writeFileSync(fails, "");
  assert.notEqual(checks(), null);
  // The files of before are back, and what passed on them went as the checks began on the others.
  mustGit(repository, "revert", "--no-edit", "HEAD");
  assert.notEqual(checks(), null);
  assert.equal(ran(), 5);
});

test("a folder with changes that are not committed takes nothing and leaves nothing", () => {
  const { repository, ran, checks } = project();
  checks();
  writeFileSync(join(repository, "left.txt"), "");
  checks();
  assert.equal(ran(), 2);
  checks();
  assert.equal(ran(), 3);
  rmSync(join(repository, "left.txt"));
  checks();
  assert.equal(ran(), 4);
});

test("checks that change the folder, or write no report, leave nothing to take", () => {
  for (const verify of [`mkdir -p coverage && echo SF:a > ${REPORT} && echo x > left.txt`, "true"]) {
    const repository = joinedProject({ verify: [verify], coverageReport: REPORT });
    commitFile(repository, ".gitignore", "coverage/\n");
    assert.equal(checksGate(projectAt(repository), () => {}).problem, null);
    assert.throws(() => readFileSync(kept(repository)), /ENOENT/);
  }
});

test("a record that cannot be read, or is not as the plugin writes it, has the checks run", () => {
  const { repository, ran, checks } = project();
  checks();
  for (const [index, text] of ["{", "[]", '{"tree":"a"}'].entries()) {
    writeFileSync(kept(repository), text);
    assert.equal(checks(), null);
    assert.equal(ran(), 2 + index);
  }
});

test("the checks of the end are kept apart from the others, and a project that names none has none", () => {
  assert.equal(
    endGate(projectAt(joinedProject()), () => {}),
    null,
  );
  const repository = joinedProject({ verify: ["true"], verifyAtEnd: ["true"] });
  const lines: string[] = [];
  checksGate(projectAt(repository), () => {});
  endGate(projectAt(repository), (line) => lines.push(line));
  const again = endGate(projectAt(repository), (line) => lines.push(line));
  assert.match(lines[0] ?? "", /^passed {3}true \([0-9.]+s\)$/);
  assert.equal(lines[1], "passed   true (before, on these same files: it is not run again)");
  assert.match(
    again?.proves.join("\n") ?? "",
    /^`true`: passed\n`verifyAtEnd` took 0m \ds, on the machine that ran it$/,
  );
});
