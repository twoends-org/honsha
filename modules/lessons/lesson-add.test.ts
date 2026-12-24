import assert from "node:assert/strict";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import {
  commitFile,
  isolateGit,
  joinedProject,
  placeShared,
  shareLessons,
  shareNothing,
  temporaryFolder,
  temporaryRepository,
} from "../../base/testing.ts";
import { workNew } from "../flow/open.ts";
import { closeOnYes, fillWork } from "../flow/testing.ts";
import { review } from "../review/rounds.ts";
import { recordReport } from "../review/testing.ts";
import {
  capture,
  forgetMachineLessons,
  lessonTopics,
  machineLessons,
  projectWithWork,
  TODAY,
  HEREDOC,
  NOW,
  STORE_FILE,
  LOCKFILE,
} from "./lesson-testing.ts";
import { isLessonsTopic, lessonAdd, lessonsOfChange } from "./lesson.ts";
import { share } from "./shared.ts";
import { test } from "node:test";

isolateGit();

/** A project whose folder `lessons` the tests' home shares, which holds no lesson of the machine's. */
function joinedHolder(): string {
  const holder = joinedProject();
  forgetMachineLessons();
  shareLessons(join(holder, "lessons"));
  return holder;
}

test("a lesson of the repository that is added after a round passed is said to be read by nobody, unless the person asked for it", () => {
  const repository = joinedProject();
  forgetMachineLessons();
  placeShared();
  workNew(repository, { slug: "add-login", lane: "standard", now: NOW }, () => {});
  fillWork(repository, "0001-add-login");
  commitFile(repository, "src.txt", "one\n");
  const after = [
    "The review passed on this change already, and no reviewer reads what is learnt after it: unless the person asked for this lesson, take it out of its file, and tell them its three lines with what the change leaves over.",
    "Where they asked, commit it with the change: `honsha review` then runs another round, which reads it.",
  ].join("\n");
  // Before the review, and while a round waits for its report, a lesson is a part of the change that is read.
  const before = capture((log) => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, log));
  assert.ok(before.endsWith("\nCommit it with the change."), before);
  mustGit(repository, "add", "--all");
  mustGit(repository, "commit", "--message", "docs: a lesson");
  review(repository, () => {});
  const waiting = capture((log) => lessonAdd(repository, "project", "shell", HEREDOC, TODAY, log));
  assert.ok(waiting.endsWith("\nCommit it with the change."), waiting);
  mustGit(repository, "checkout", "--", ".");
  rmSync(join(repository, "docs", "lessons", "shell.md"));

  const head = mustGit(repository, "rev-parse", "HEAD").slice(0, 10);
  recordReport(repository, "reviewer", `pass ${head}\n\n## Findings\n\nnone\n`, () => {});
  const passed = capture((log) => lessonAdd(repository, "project", "shell", HEREDOC, TODAY, log));
  assert.ok(passed.endsWith(`\n${after}`), passed);
  assert.doesNotMatch(passed, /^Commit it with the change\.$/m);
  // The machine's lesson is of no repository, and of no review.
  const machine = capture((log) => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, log));
  assert.doesNotMatch(machine, /Left over|Commit it/);
  // Once the change is another, the round that passed read none of it, and the lesson goes with what is reviewed next.
  rmSync(join(repository, "docs", "lessons", "shell.md"));
  commitFile(repository, "src.txt", "two\n");
  const changed = capture((log) => lessonAdd(repository, "project", "shell", HEREDOC, TODAY, log));
  assert.ok(changed.endsWith("\nCommit it with the change."), changed);
});

test("a project's lesson is written in the repository, under the work that learnt it", () => {
  const { repository } = projectWithWork();
  const shown = capture((log) => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, log));
  assert.match(shown, /^added {4}docs\/lessons\/build\.md \(1 of 10\)\nCommit it with the change\.$/);
  assert.equal(
    readFileSync(join(repository, "docs", "lessons", "build.md"), "utf8"),
    "# Lessons: build\n\n## 2026-12-06, 0001-add-login\n\n- Symptom: The build passes here and fails in CI.\n- Cause: The lockfile was not committed.\n- Do: Commit the lockfile with the manifest.\n",
  );
});

test("a project's lesson needs an open work, since nothing changes in the repository outside one", () => {
  const onMain = joinedProject();
  assert.throws(() => lessonAdd(onMain, "project", "build", LOCKFILE, TODAY, () => {}), /no change is open here/);
  assert.ok(!existsSync(join(onMain, "docs", "lessons")));

  const { repository } = projectWithWork();
  fillWork(repository, "0001-add-login");
  closeOnYes(repository, NOW, () => {});
  assert.throws(
    () => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {}),
    /is closed, and a project's lesson is committed with an open change/,
  );
});

test("the machine's lesson is written in the plugin's folder of the person's home, with no work open and no shared folder", () => {
  const repository = joinedProject();
  forgetMachineLessons();
  shareNothing();
  const shown = capture((log) => lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, log));
  assert.match(shown, /^added {4}shell\.md, in the machine's lessons \(1 of 10\)$/);
  assert.match(
    readFileSync(join(machineLessons(), "shell.md"), "utf8"),
    /^# Lessons: shell\n\n## 2026-12-06\n\n- Symptom: A script/,
  );
  assert.ok(!existsSync(join(repository, "docs", "lessons")));
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], shared: [] });
  // Every project of the machine reads it.
  assert.deepEqual(lessonTopics(joinedProject()).machine, ["shell"]);

  // A session that works on a project writes nothing in a shared folder, whatever holds it.
  const holder = temporaryRepository();
  shareLessons(join(holder, "lessons"));
  lessonAdd(repository, "machine", "shell", LOCKFILE, TODAY, () => {});
  assert.equal(mustGit(holder, "status", "--porcelain", "--untracked-files=all"), "");
});

test("the shared lessons are there with their folder: a machine where it is gone, or that shares none, has the others", () => {
  const { repository, holder } = projectWithWork();
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  writeFileSync(join(holder, "lessons", "store.md"), STORE_FILE);
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], shared: ["store"] });

  rmSync(holder, { recursive: true });
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], shared: [] });
  shareNothing();
  assert.deepEqual(lessonTopics(repository), { project: [], machine: ["shell"], shared: [] });
});

test("a shared lesson is written in the repository that holds the folder alone, with a change of it", () => {
  const { repository, holder } = projectWithWork();
  assert.throws(
    () => lessonAdd(repository, "shared", "build", LOCKFILE, TODAY, () => {}),
    /a shared lesson is written in the repository that holds the shared folder, with a change of it\. Write this one as the project's/,
  );
  assert.deepEqual(readdirSync(join(holder, "lessons")), []);
  // A machine that shares no folder hears the same, and nothing of how one is shared: that is the person's to do.
  shareNothing();
  assert.throws(
    () => lessonAdd(repository, "shared", "build", LOCKFILE, TODAY, () => {}),
    /^Error: a shared lesson is written in the repository that holds the shared folder, with a change of it\. Write this one as the project's \(`honsha lesson add project <topic>`\), and tell the person that it may hold for other projects$/,
  );

  // In that repository it is a lesson as a project's is: a file of the repository, committed with the work that wrote it.
  const own = joinedHolder();
  assert.throws(() => lessonAdd(own, "shared", "build", LOCKFILE, TODAY, () => {}), /no change is open here/);
  workNew(own, { slug: "gather-lessons", lane: "quick", now: NOW }, () => {});
  const shown = capture((log) => lessonAdd(own, "shared", "build", LOCKFILE, TODAY, log));
  assert.match(shown, /^added {4}lessons\/build\.md \(1 of 10\)\nCommit it with the change\.$/);
  assert.match(
    readFileSync(join(own, "lessons", "build.md"), "utf8"),
    /^# Lessons: build\n\n## 2026-12-06, 0001-gather-lessons\n\n- Symptom: The build passes/,
  );
  // The lessons of the project that the repository is are another store.
  lessonAdd(own, "project", "layout", HEREDOC, TODAY, () => {});
  assert.deepEqual(lessonTopics(own), { project: ["layout"], machine: [], shared: ["build"] });

  // The machine may share the folder by another path that leads to it.
  const link = join(temporaryFolder(), "shared");
  symlinkSync(own, link, "junction");
  shareLessons(join(link, "lessons"));
  lessonAdd(own, "shared", "shell", HEREDOC, TODAY, () => {});
  assert.ok(existsSync(join(own, "lessons", "shell.md")));
});

test("a shared lesson is written from every worktree of the repository that holds the folder, in the one of its work", () => {
  const holder = joinedHolder();
  // The repository's main folder has a work of its own open, which wrote a topic that is not committed yet.
  workNew(holder, { slug: "first", lane: "quick", now: NOW }, () => {});
  writeFileSync(join(holder, "lessons", "store.md"), STORE_FILE);
  const tree = join(temporaryFolder(), "tree");
  mustGit(holder, "worktree", "add", "--quiet", "--detach", tree, "main");
  assert.throws(() => lessonAdd(tree, "shared", "build", LOCKFILE, TODAY, () => {}), /no change is open here/);
  workNew(tree, { slug: "second", lane: "quick", now: NOW }, () => {});
  const name = mustGit(tree, "branch", "--show-current").replace("work/", "");

  const shown = capture((log) => lessonAdd(tree, "shared", "build", LOCKFILE, TODAY, log));
  assert.match(shown, /^added {4}lessons\/build\.md \(1 of 10\)\nCommit it with the change\.$/);
  assert.match(
    readFileSync(join(tree, "lessons", "build.md"), "utf8"),
    new RegExp(`^# Lessons: build\\n\\n## 2026-12-06, ${name}\\n\\n- Symptom: The build passes`),
  );
  // A new topic is set beside those of the folder where it is written, and the main folder's are not there.
  const next = capture((log) => lessonAdd(tree, "shared", "shell", HEREDOC, TODAY, log));
  assert.match(next, /\n"shell" is a new topic\. If the lesson belongs to one of these, move it there: build\.\n/);
  assert.deepEqual(readdirSync(join(holder, "lessons")), ["store.md"]);

  // The machine may share the folder of a worktree, and the work be open in the main folder.
  shareLessons(join(tree, "lessons"));
  lessonAdd(holder, "shared", "ci", LOCKFILE, TODAY, () => {});
  assert.deepEqual(readdirSync(join(holder, "lessons")).toSorted(), ["ci.md", "store.md"]);
  assert.ok(!existsSync(join(tree, "lessons", "ci.md")));

  // A closed work writes nothing, in a worktree as in the main folder.
  fillWork(tree, name);
  closeOnYes(tree, NOW, () => {});
  assert.throws(
    () => lessonAdd(tree, "shared", "tests", LOCKFILE, TODAY, () => {}),
    /is closed, and a shared lesson is committed with an open change/,
  );
  assert.ok(!existsSync(join(tree, "lessons", "tests.md")));
});

test("a clone of the repository that holds a shared folder, or another project in it, writes none", () => {
  const holder = joinedHolder();
  const clone = join(temporaryFolder(), "clone");
  mustGit(holder, "clone", "--quiet", holder, clone);
  workNew(clone, { slug: "copy", lane: "quick", now: NOW }, () => {});
  assert.throws(
    () => lessonAdd(clone, "shared", "build", LOCKFILE, TODAY, () => {}),
    /a shared lesson is written in the repository that holds the shared folder, with a change of it/,
  );
  assert.ok(!existsSync(join(clone, "lessons")));
  assert.deepEqual(readdirSync(join(holder, "lessons")), []);
  // Nor does any where the folder that the machine names is gone.
  rmSync(holder, { recursive: true });
  assert.throws(
    () => lessonAdd(clone, "shared", "build", LOCKFILE, TODAY, () => {}),
    /a shared lesson is written in the repository that holds the shared folder, with a change of it/,
  );

  // A repository of git that holds the shared lessons in a project of its own, and another project.
  const whole = temporaryRepository();
  commitFile(whole, "shared/honsha.json", '{ "verify": [] }\n');
  commitFile(whole, "other/honsha.json", '{ "verify": [] }\n');
  shareLessons(join(whole, "shared", "lessons"));
  workNew(join(whole, "other"), { slug: "beside", lane: "quick", now: NOW }, () => {});
  assert.throws(
    () => lessonAdd(join(whole, "other"), "shared", "build", LOCKFILE, TODAY, () => {}),
    /a shared lesson is written in the repository that holds the shared folder, with a change of it/,
  );
  assert.ok(!existsSync(join(whole, "other", "lessons")));
  // A worktree of that repository holds it too.
  const tree = join(temporaryFolder(), "tree");
  mustGit(whole, "worktree", "add", "--quiet", "--detach", tree, "main");
  workNew(join(tree, "shared"), { slug: "inside", lane: "quick", now: NOW }, () => {});
  lessonAdd(join(tree, "shared"), "shared", "build", LOCKFILE, TODAY, () => {});
  assert.ok(existsSync(join(tree, "shared", "lessons", "build.md")));
});

test("a store that does not exist, a wrong topic and a wrong lesson write nothing", () => {
  const { repository } = projectWithWork();
  assert.throws(
    () => lessonAdd(repository, "plugin", "build", LOCKFILE, TODAY, () => {}),
    /a lesson is the project's, the machine's or a shared one: "plugin" is none of project, machine, shared/,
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

test("a project's lesson whose symptom a shared folder holds already is written, and said to be there", () => {
  const { repository, holder } = projectWithWork();
  writeFileSync(join(holder, "lessons", "store.md"), STORE_FILE);
  const same =
    "Symptom: an install took a version that was published an hour before\nCause: No wait here.\nDo: Set it.\n";
  const shown = capture((log) => lessonAdd(repository, "project", "install", same, TODAY, log));
  assert.match(
    shown,
    /^added {4}docs\/lessons\/install\.md \(1 of 10\)\nThe shared lessons hold this symptom already, in `store` under "2026-12-01", and every project reads it there: keep this one only if it says more of this project, and take it out of its file before the commit if it does not\.\nCommit it with the change\.$/,
  );
  assert.ok(existsSync(join(repository, "docs", "lessons", "install.md")));

  // Another symptom, the machine's store, and a machine without the folder hear nothing of it.
  assert.doesNotMatch(
    capture((log) => lessonAdd(repository, "project", "build", LOCKFILE, TODAY, log)),
    /The shared lessons/,
  );
  assert.doesNotMatch(
    capture((log) => lessonAdd(repository, "machine", "install", same, TODAY, log)),
    /The shared lessons/,
  );
  shareNothing();
  const other = same.replace("Cause: No wait here.", "Cause: Another cause.");
  assert.doesNotMatch(
    capture((log) => lessonAdd(repository, "project", "store", other, TODAY, log)),
    /The shared lessons/,
  );
});

test("the lessons that a work wrote are named to it, where the machine shares a folder that they may be for", () => {
  const { repository, holder } = projectWithWork();
  assert.deepEqual(lessonsOfChange(repository, "0001-add-login"), []);
  lessonAdd(repository, "project", "build", LOCKFILE, TODAY, () => {});
  lessonAdd(repository, "project", "shell", HEREDOC, TODAY, () => {});
  // A lesson of another work, and the machine's, are none of this work's.
  writeFileSync(
    join(repository, "docs", "lessons", "ci.md"),
    "# Lessons: ci\n\n## 2026-12-01, 0000-set-up\n\n- Symptom: The job hangs.\n- Cause: It waits.\n- Do: Pass --yes.\n",
  );
  lessonAdd(repository, "machine", "shell", HEREDOC, TODAY, () => {});
  assert.deepEqual(lessonsOfChange(repository, "0001-add-login"), [
    "The change wrote these lessons:",
    "- build: The build passes here and fails in CI.",
    "- shell: A script written in a heredoc lost its backslashes.",
    "Show them to the person, and say which would hold for other projects too. Write nothing in a shared folder from here: a lesson for more projects than one is written in the repository that holds the folder, by a change of it, and taking one there is the person's to do.",
  ]);
  assert.deepEqual(lessonsOfChange(repository, "0000-set-up").slice(0, 2), [
    "The change wrote this lesson:",
    "- ci: The job hangs.",
  ]);
  // A work whose name ends as this one's is another work.
  assert.deepEqual(lessonsOfChange(repository, "add-login"), []);
  // What a shared folder holds already is said, so that nobody proposes it again.
  writeFileSync(join(holder, "lessons", "ci.md"), "# Lessons: ci\n\n## 2026-11-30\n\n- Symptom: the job hangs\n");
  // A lesson that is shared is shown, and nobody is asked whether it would hold elsewhere: it does already.
  assert.deepEqual(lessonsOfChange(repository, "0000-set-up"), [
    "The change wrote this lesson:",
    "- ci: The job hangs. (the shared lessons hold this symptom already, in `ci`)",
    "Show it to the person.",
  ]);
  // Among several the question is of those that the shared lessons do not hold, and of none where it holds them all.
  const held = "# Lessons: build\n\n## 2026-11-30\n\n- Symptom: the build passes here and fails in CI\n";
  writeFileSync(join(holder, "lessons", "build.md"), held);
  assert.deepEqual(lessonsOfChange(repository, "0001-add-login"), [
    "The change wrote these lessons:",
    "- build: The build passes here and fails in CI. (the shared lessons hold this symptom already, in `build`)",
    "- shell: A script written in a heredoc lost its backslashes.",
    "Show them to the person, and say whether the one that the shared lessons do not hold would hold for other projects too. Write nothing in a shared folder from here: a lesson for more projects than one is written in the repository that holds the folder, by a change of it, and taking one there is the person's to do.",
  ]);
  const third =
    "# Lessons: ci\n\n## 2026-12-06, 0001-add-login\n\n- Symptom: The cache is stale.\n- Cause: c\n- Do: d\n";
  writeFileSync(join(repository, "docs", "lessons", "cache.md"), third.replace("Lessons: ci", "Lessons: cache"));
  assert.match(
    lessonsOfChange(repository, "0001-add-login").at(-1) ?? "",
    /^Show them to the person, and say which of those that the shared lessons do not hold would hold for other projects too\. /,
  );
  rmSync(join(repository, "docs", "lessons", "cache.md"));
  const both = `${held}\n## 2026-11-29\n\n- Symptom: a script written in a heredoc lost its backslashes\n`;
  writeFileSync(join(holder, "lessons", "build.md"), both);
  assert.equal(lessonsOfChange(repository, "0001-add-login").at(-1), "Show them to the person.");

  // A folder that is gone is none to take a lesson to.
  rmSync(holder, { recursive: true });
  assert.deepEqual(lessonsOfChange(repository, "0001-add-login"), []);
  shareNothing();
  assert.deepEqual(lessonsOfChange(repository, "0001-add-login"), []);
});

test("of two shared folders of one repository a lesson goes in the one that the command runs in", () => {
  forgetMachineLessons();
  shareNothing();
  const own = joinedProject({ modulesOff: ["flow"] });
  for (const name of ["alpha", "beta"]) {
    mkdirSync(join(own, name));
    share(own, name, () => {});
  }
  assert.throws(
    () => lessonAdd(own, "shared", "build", LOCKFILE, TODAY, () => {}),
    /holds more than one shared folder, alpha\/, beta\/: run it in the one that is to hold the lesson$/,
  );
  lessonAdd(join(own, "beta"), "shared", "build", LOCKFILE, TODAY, () => {});
  assert.ok(existsSync(join(own, "beta", "build.md")) && !existsSync(join(own, "alpha", "build.md")));
  for (const path of ["alpha/build.md", "beta/build.md"]) assert.ok(isLessonsTopic(own, path), path);
});

test("a repository that is itself the shared folder writes its lessons at its top", () => {
  const own = joinedProject();
  forgetMachineLessons();
  shareLessons(own);
  workNew(own, { slug: "gather-lessons", lane: "quick", now: NOW }, () => {});
  const shown = capture((log) => lessonAdd(own, "shared", "build", LOCKFILE, TODAY, log));
  assert.match(shown, /^added {4}build\.md \(1 of 10\)\n/);
  assert.deepEqual(lessonTopics(own).shared, ["build"]);
  assert.deepEqual([isLessonsTopic(own, "build.md"), isLessonsTopic(own, "docs/build.md")], [true, false]);
});
