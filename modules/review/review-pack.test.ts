import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { commitFile, isolateGit, joinedProject } from "../../base/testing.ts";
import { workNew } from "../flow/open.ts";
import { fillWork } from "../flow/testing.ts";
import { editWork, head, NOW, record, runReview, workWithChange, roundFile, NAME } from "./review-testing.ts";
import { readRounds } from "./state.ts";
import { recordReport } from "./testing.ts";
import { test } from "node:test";

isolateGit();

test("a review builds the pack of the change, without the work's file, and names the reviewer", () => {
  const repository = workWithChange();
  const shown = runReview(repository);
  assert.match(shown, new RegExp(`Round 1, on commit ${head(repository).slice(0, 7)}`));
  assert.match(shown, /honsha:reviewer {3}Pack: .*\/\.git\/honsha\/review\/0001-add-login\/round-1\/pack\.md/);
  assert.doesNotMatch(shown, /security/);
  assert.match(
    shown,
    /^Start the checks in the background first, and do not wait for them: `honsha review checks`\.$/m,
  );
  assert.match(
    shown,
    /you carry none\. When they have ended, run `honsha review record`\. Wait for no check before that: /,
  );

  const diff = readFileSync(roundFile(repository, 1, "diff.patch"), "utf8");
  assert.match(diff, /\+\+\+ b\/src\.txt/);
  assert.doesNotMatch(diff, /docs\/work/);
  const pack = readFileSync(roundFile(repository, 1, "pack.md"), "utf8");
  assert.match(pack, /### Intent\n\n> Do it\./);
  assert.match(pack, /### Plan\n\n> One step\.\n>\n> Writes: src\.txt\n>\n> Approved: "ok"/);
  assert.match(pack, /A\tsrc\.txt/);
  assert.doesNotMatch(pack, /What changed|It is done\.\n(?:> ?)?\n(?:> )?### Deviations/);
  assert.match(pack, /^## Card: Code$/m);
  assert.doesNotMatch(pack, /^## Card: Security$/m);
  assert.ok(!existsSync(roundFile(repository, 1, "since.patch")));
});

test("the pack's files show each name as the plugin quotes it, and a file that moved by both its names", () => {
  // DEL is a control character that git quotes, and that every system allows in a file's name.
  const repository = joinedProject();
  commitFile(repository, "src.txt", "one\n");
  workNew(repository, { slug: "add-login", lane: "standard", now: NOW }, () => {});
  fillWork(repository, NAME);
  commitFile(repository, "src/odd\u007f.js", "two\n");
  mustGit(repository, "mv", "src.txt", "moved\u007f.txt");
  mustGit(repository, "commit", "--message", "chore: move src.txt");
  runReview(repository);
  const pack = readFileSync(roundFile(repository, 1, "pack.md"), "utf8");
  const files =
    /^## Files\n\n([\s\S]*?)\n\n## /m
      .exec(pack)?.[1]
      ?.split("\n")
      .map((line) => line.slice("> ".length)) ?? [];
  assert.deepEqual(files.toSorted(), ['A\t"src/odd\\u007f.js"', 'R100\tsrc.txt\t"moved\\u007f.txt"']);
  assert.doesNotMatch(pack, /\\177/);
});

test("the pack's patch is a patch, whatever the person's git is set to show a diff with", () => {
  const repository = workWithChange();
  mustGit(repository, "config", "diff.external", "node --version");
  mustGit(repository, "config", "color.ui", "always");
  runReview(repository);
  assert.match(readFileSync(roundFile(repository, 1, "diff.patch"), "utf8"), /^\+\+\+ b\/src\.txt$/m);
});

test("the pack holds a change that attributes or a submodule's settings keep out of a diff, and a round does not stand for it", () => {
  const repository = workWithChange();
  commitFile(repository, ".gitattributes", "*.txt diff=same\n*.js -diff\n");
  commitFile(repository, ".gitmodules", '[submodule "part"]\n\tpath = part\n\turl = ./part\n\tignore = all\n');
  mustGit(repository, "config", "diff.same.textconv", "git --version #");
  mkdirSync(join(repository, "part"));
  const part = (commit: string): void => {
    mustGit(repository, "update-index", "--add", "--cacheinfo", `160000,${commit},part`);
    mustGit(repository, "commit", "--message", "chore: move the part");
  };
  part(mustGit(repository, "rev-parse", "main"));
  commitFile(repository, "code.js", "one\n");
  runReview(repository);
  // Where a submodule comes from is read for security too.
  const both = (): void => {
    record(repository, "reviewer", "pass");
    record(repository, "security-reviewer", "pass");
  };
  both();
  const read = head(repository);
  const files = (round: number): string => readFileSync(roundFile(repository, round, "pack.md"), "utf8");
  assert.match(files(1), /^> A\tpart$/m);
  assert.match(readFileSync(roundFile(repository, 1, "diff.patch"), "utf8"), /^\+one$/m);

  const changes = [
    (): void => commitFile(repository, "src.txt", "another text\n"),
    (): void => commitFile(repository, "code.js", "two\n"),
    (): void => part(read),
  ];
  const shows = [/^\+another text$/m, /^\+two$/m, new RegExp(`^\\+Subproject commit ${read}$`, "m")];
  for (const [index, change] of changes.entries()) {
    change();
    assert.match(runReview(repository), new RegExp(`^Round ${index + 2}, on commit`, "m"));
    assert.match(readFileSync(roundFile(repository, index + 2, "since.patch"), "utf8"), shows[index] ?? /never/);
    both();
  }
});

test("a symbolic link that the commit holds is named in the pack, for the reviewers to open none", () => {
  const repository = workWithChange();
  // Git then takes a plain file for the link, on a machine that lets nobody make one too.
  mustGit(repository, "config", "core.symlinks", "false");
  writeFileSync(join(repository, "notes"), "../../outside");
  const target = mustGit(repository, "hash-object", "-w", "notes");
  mustGit(repository, "update-index", "--add", "--cacheinfo", `120000,${target},notes`);
  mustGit(repository, "commit", "--message", "chore: link the notes");
  runReview(repository);
  assert.match(
    readFileSync(roundFile(repository, 1, "pack.md"), "utf8"),
    /^- The repository holds symbolic links, .+:\n {2}- `notes`$/m,
  );
});

test("the pack says which of the project's checks run while the reviewers read, and that no word of their end comes", () => {
  const repository = workWithChange();
  const shown = runReview(repository);
  assert.match(shown, /^passed {3}node -e/m);
  assert.match(
    readFileSync(roundFile(repository, 1, "pack.md"), "utf8"),
    /^- What runs on this commit while you read\. You are not told how it ends, .+:\n {2}- `node -e "process\.exit\(0\)"`$/m,
  );
  assert.match(
    readFileSync(join(repository, ".git", "honsha", "verify.log"), "utf8"),
    new RegExp(`^honsha verify, on ${head(repository)}\n`),
  );
});

test("a command that holds a backquote does not end what sets it apart in the pack", () => {
  const repository = workWithChange();
  commitFile(repository, "honsha.json", '{ "verify": ["echo `pwd`"] }\n');
  runReview(repository);
  assert.match(readFileSync(roundFile(repository, 1, "pack.md"), "utf8"), /^ {2}- `` echo `pwd` ``$/m);
});

test("a change of a project that names no check is not sent to the reviewers", () => {
  const repository = workWithChange();
  commitFile(repository, "honsha.json", "{}\n");
  assert.throws(() => runReview(repository), /^Error: no command that checks the project is set/);
  assert.deepEqual(readRounds(repository, NAME), []);
});

test("a sensitive file, or the planned lane, adds the security reviewer", () => {
  const byPath = workWithChange("auth.js");
  const shown = runReview(byPath);
  assert.match(shown, /Read for security too, because of authentication, sessions or permissions: `auth\.js`/);
  assert.match(shown, /honsha:security-reviewer/);
  const pack = readFileSync(roundFile(byPath, 1, "pack.md"), "utf8");
  assert.match(pack, /^- Read for security too, because of authentication/m);
  assert.match(pack, /^## Card: Code$/m);
  assert.match(pack, /^## Card: Security$/m);

  const byLane = workWithChange("src.txt", "planned");
  assert.match(runReview(byLane), /the planned lane, whose changes every reviewer reads/);
  assert.deepEqual(readRounds(byLane, NAME)[0]?.reviewers, ["reviewer", "security-reviewer"]);
});

test("the quick lane has no review, and a branch that changes only its work's file has nothing to review", () => {
  const quick = joinedProject();
  workNew(quick, { slug: "add-login", lane: "quick", now: NOW }, () => {});
  fillWork(quick, NAME);
  assert.match(runReview(quick), /The quick lane has no review/);

  const empty = joinedProject();
  workNew(empty, { slug: "add-login", lane: "standard", now: NOW }, () => {});
  fillWork(empty, NAME);
  assert.throws(
    () => runReview(empty),
    /there is nothing to review: no commit since main changes anything but docs\/work\/0001-add-login\.md, the author's account of it/,
  );
});

test("another work's file, and any other file under the works' folder, is the change's: only the work's own is left out", () => {
  const repository = joinedProject();
  commitFile(repository, "docs/work/0001-first.md", "# 0001 First\n");
  const name = "0002-add-login";
  workNew(repository, { slug: "add-login", lane: "standard", now: NOW }, () => {});
  fillWork(repository, name);
  commitFile(repository, "docs/work/0001-first.md", "# 0001 First, changed\n");
  commitFile(repository, "docs/work/migrations/1.sql", "create table people (name text);\n");
  const shown = runReview(repository);
  assert.match(shown, /Read for security too, because of a data schema: `docs\/work\/migrations\/1\.sql`/);
  assert.match(shown, /honsha:security-reviewer/);
  const file = (round: number, part: string): string =>
    readFileSync(join(repository, ".git", "honsha", "review", name, `round-${round}`, part), "utf8");
  const pack = file(1, "pack.md");
  assert.match(pack, /^> M\tdocs\/work\/0001-first\.md$/m);
  assert.match(pack, /^> A\tdocs\/work\/migrations\/1\.sql$/m);
  assert.doesNotMatch(pack, /\tdocs\/work\/0002-add-login\.md/);
  const diff = file(1, "diff.patch");
  assert.match(diff, /^\+\+\+ b\/docs\/work\/0001-first\.md$/m);
  assert.match(diff, /^\+\+\+ b\/docs\/work\/migrations\/1\.sql$/m);
  assert.doesNotMatch(diff, /0002-add-login/);

  const at = head(repository).slice(0, 10);
  for (const reviewer of ["reviewer", "security-reviewer"] as const)
    recordReport(
      repository,
      reviewer,
      `fail ${at}\n\n## Findings\n\n1. [medium] docs/work/0001-first.md:1 — wrong\n`,
      () => {},
    );
  const own = join(repository, "docs", "work", `${name}.md`);
  writeFileSync(own, readFileSync(own, "utf8").replace("It is done.\n\n### Deviations", "Fixed.\n\n### Deviations"));
  writeFileSync(join(repository, "docs", "work", "0001-first.md"), "# 0001 First, fixed\n");
  mustGit(repository, "commit", "--all", "--message", "fix the first work's file");
  assert.match(runReview(repository), /Round 2, on commit/);
  const since = file(2, "since.patch");
  assert.match(since, /^\+\+\+ b\/docs\/work\/0001-first\.md$/m);
  assert.doesNotMatch(since, /0002-add-login/);
});

test("the reviewers read a commit: uncommitted changes stop the review", () => {
  const repository = workWithChange();
  commitFile(repository, "more.txt", "x\n");
  mustGit(repository, "reset", "--soft", "HEAD~1");
  assert.throws(() => runReview(repository), /changes that are not committed/);
});

test("the change is read against what was asked and approved: a work that lacks it is not reviewed", () => {
  // The file as the template gives it, with a change committed all the same.
  const repository = joinedProject();
  workNew(repository, { slug: "add-login", lane: "standard", now: NOW }, () => {});
  commitFile(repository, "src.txt", "one\n");
  assert.throws(
    () => runReview(repository),
    /^Error: the change is read against what the person asked and approved, and docs\/work\/0001-add-login\.md lacks it:\n"Intent" is not filled in\n"Scope" is not filled in\n"Acceptance criteria" is not filled in\n"Plan" is not filled in\n"Plan" is not approved: /,
  );
  assert.ok(!existsSync(roundFile(repository, 1, "pack.md")));

  // The outcome is not filled in either: it comes after the review, which does not ask for it.
  const unapproved = workWithChange();
  editWork(unapproved, (text) =>
    text.replace(/^Approved: .*$/m, "Approved:").replace(/^It is done\.$/m, "<what is true now>"),
  );
  assert.throws(() => runReview(unapproved), /lacks it:\n"Plan" is not approved: [^\n]+$/);
  editWork(unapproved, (text) => text.replace(/^Approved:$/m, 'Approved: "ok" (2026-12-06)'));
  assert.match(runReview(unapproved), /Start this agent at the effort `xhigh`, with this prompt and nothing more:/);
});
