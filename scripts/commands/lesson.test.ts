import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { recordMachineFolder } from "../lib/project.ts";
import { closeOnYes, fillWork, isolateGit, joinedProject, mustGit, temporaryFolder } from "../lib/testing.ts";
import { lessonAdd, lessonFind, lessonTopics } from "./lesson.ts";
import { workNew } from "./work.ts";

isolateGit();

const TODAY = "2026-12-06";
const LOCKFILE =
  "Symptom: The build passes here and fails in CI.\nCause: The lockfile was not committed.\nDo: Commit the lockfile with the manifest.\n";
const HEREDOC =
  "Symptom: A script written in a heredoc lost its backslashes.\nCause: The shell reads them.\nDo: Write the file with the edit tool.\n";

function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** A project with an open work of the quick lane, and the machine's folder named as a session's start names it. */
function projectWithWork(): { repository: string; machine: string } {
  const repository = joinedProject();
  const machine = temporaryFolder();
  recordMachineFolder(repository, machine);
  workNew(repository, { slug: "add-login", lane: "quick", today: TODAY }, () => {});
  return { repository, machine };
}

test("a project's lesson is written in the repository, under the work that learnt it", () => {
  const { repository } = projectWithWork();
  const shown = capture((log) => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, log));
  assert.match(shown, /^added {4}docs\/lessons\/build\.md \(1 of 10\)\nCommit it with the work\.$/);
  assert.equal(
    readFileSync(join(repository, "docs", "lessons", "build.md"), "utf8"),
    "# Lessons: build\n\n## 2026-12-06, 0001-add-login\n\n- Symptom: The build passes here and fails in CI.\n- Cause: The lockfile was not committed.\n- Do: Commit the lockfile with the manifest.\n",
  );
});

test("a project's lesson needs an open work, since nothing changes in the repository outside one", () => {
  const onMain = joinedProject();
  assert.throws(() => lessonAdd(onMain, "project", "build", LOCKFILE, TODAY, () => {}), /main is no work's branch/);
  assert.ok(!existsSync(join(onMain, "docs", "lessons")));

  const { repository } = projectWithWork();
  fillWork(repository, "0001-add-login");
  closeOnYes(repository, TODAY, () => {});
  assert.throws(
    () => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {}),
    /is closed, and a project's lesson is committed with an open work/,
  );
});

test("the machine's lesson is written outside the repository, with or without a work", () => {
  const { repository, machine } = projectWithWork();
  mustGit(repository, "switch", "main");
  const shown = capture((log) => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, log));
  assert.match(shown, /^added {4}shell\.md, in the machine's lessons \(1 of 10\)$/);
  assert.match(
    readFileSync(join(machine, "lessons", "shell.md"), "utf8"),
    /^# Lessons: shell\n\n## 2026-12-06\n\n- Symptom: A script/,
  );
  assert.ok(!existsSync(join(repository, "docs", "lessons")));
});

test("the machine's lessons wait for a session to name their folder", () => {
  const repository = joinedProject();
  assert.throws(
    () => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {}),
    /the machine's lessons have no folder yet/,
  );
  assert.deepEqual(lessonTopics(repository), { project: [], machine: [] });
});

test("a store that does not exist, a wrong topic and a wrong lesson write nothing", () => {
  const { repository } = projectWithWork();
  assert.throws(
    () => lessonAdd(repository, "plugin", "build", LOCKFILE, TODAY, () => {}),
    /"plugin" is neither of project, machine/,
  );
  assert.throws(() => lessonAdd(repository, "project", "Build", LOCKFILE, TODAY, () => {}), /is no name for a topic/);
  assert.throws(
    () => lessonAdd(repository, "project", "build", "It broke.", TODAY, () => {}),
    /a lesson is three lines/,
  );
  assert.ok(!existsSync(join(repository, "docs", "lessons")));
});

test("a new topic names the ones that the store has, so that a lesson is not put beside its own topic", () => {
  const { repository } = projectWithWork();
  lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {});
  const shown = capture((log) =>
    lessonAdd(
      repository,
      "project",
      "ci",
      "Symptom: The job hangs.\nCause: It waits for input.\nDo: Pass --yes.\n",
      TODAY,
      log,
    ),
  );
  assert.match(shown, /"ci" is a new topic\. If the lesson belongs to one of these, move it there: build\./);
  const again = capture((log) =>
    lessonAdd(
      repository,
      "project",
      "ci",
      "Symptom: The job is slow.\nCause: No cache.\nDo: Cache the store.\n",
      TODAY,
      log,
    ),
  );
  assert.doesNotMatch(again, /new topic/);
  assert.match(again, /\(2 of 10\)/);
});

test("the lessons of both stores are found by their words, and the topics are named with no word", () => {
  const { repository } = projectWithWork();
  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "No lesson is written yet.",
  );
  lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {});
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});

  assert.equal(
    capture((log) => lessonFind(repository, [], log)),
    "project: build (1)\nmachine: shell (1)",
  );
  assert.deepEqual(lessonTopics(repository), { project: ["build"], machine: ["shell"] });
  assert.equal(
    capture((log) => lessonFind(repository, ["lockfile"], log)),
    "build (project), 2026-12-06, 0001-add-login\n  Symptom: The build passes here and fails in CI.\n  Cause: The lockfile was not committed.\n  Do: Commit the lockfile with the manifest.",
  );
  const both = capture((log) => lessonFind(repository, ["the"], log));
  assert.match(both, /^build \(project\)[\s\S]*\n\nshell \(machine\), 2026-12-06\n/);
  // The words of a request are found one by one, and the lesson that holds the most of them comes first.
  assert.match(
    capture((log) => lessonFind(repository, ["heredoc", "lockfile", "shell"], log)),
    /^shell \(machine\)[\s\S]*\n\nbuild \(project\)/,
  );
  assert.match(
    capture((log) => lessonFind(repository, ["kubernetes"], log)),
    /^No lesson holds any of: kubernetes\./,
  );
});

test("a work is shown, as it opens, the lessons that hold a word of its name", () => {
  const { repository, machine } = projectWithWork();
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  const open = (slug: string, title?: string): string => {
    const other = joinedProject();
    recordMachineFolder(other, machine);
    return capture((log) => workNew(other, { slug, lane: "quick", title, today: TODAY }, log));
  };

  assert.match(
    open("fix-heredoc-script"),
    /switched to work\/0001-fix-heredoc-script\n\nEarlier work left these lessons, which hold a word of this work's name\. Read them before you plan:\n\nshell \(machine\), 2026-12-06\n {2}Symptom: A script written in a heredoc lost its backslashes\.\n[\s\S]*\n\n`honsha lesson find <words>` looks further, with the words of the person's request\.\n\nNext: /,
  );
  assert.match(open("add-login", "Keep the backslashes"), /Earlier work left these lessons[\s\S]*shell \(machine\)/);
  assert.match(
    open("add-login"),
    /switched to work\/0001-add-login\n\nNo lesson holds a word of this work's name\. `honsha lesson find <words>` looks further/,
  );
  // Where no lesson is written yet, a work is told nothing of them.
  const fresh = capture((log) => workNew(joinedProject(), { slug: "add-login", lane: "quick", today: TODAY }, log));
  assert.match(fresh, /switched to work\/0001-add-login\n\nNext: /);
});
