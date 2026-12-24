import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { stateFolder } from "../../base/project.ts";
import type { Readers } from "../../base/readers.ts";
import {
  commitFile,
  isolateGit,
  joinedProject,
  placeShared,
  shareNothing,
  temporaryFolder,
  temporaryRepository,
} from "../../base/testing.ts";
import { shellRefusal } from "../guards/shell.ts";
import { lessonAdd } from "../lessons/lesson.ts";
import { init } from "../setup/init.ts";
import { runVerify } from "../quality/run.ts";
import { workCheck, workReopen } from "./close.ts";
import { workNew } from "./open.ts";
import { closeOnYes, fillWork } from "./testing.ts";
import { momentOf, parseWork } from "./work-file.ts";
import { capture, open, LATER, NOW, PASSES } from "./work-testing.ts";
import { test } from "node:test";

isolateGit();

const TODAY = "2026-12-06";
test("a repository with no file of Node.js joins, and its first work closes on a check that `sh` runs", () => {
  const repository = temporaryRepository();
  commitFile(repository, "main.py", 'print("hello")\n');
  commitFile(repository, "check.sh", "test -f main.py\n");
  init(repository, () => {});
  writeFileSync(join(repository, "honsha.json"), `${JSON.stringify({ verify: ["sh check.sh"] })}\n`);
  open(repository, "join-honsha");
  fillWork(repository, "0001-join-honsha");
  for (const name of ["architecture", "conventions", "data-model", "vision"])
    writeFileSync(join(repository, "docs", "project", `${name}.md`), `# ${name}\n\nWhat holds here.\n`);
  mustGit(repository, "commit", "--all", "--message", "docs: describe the project");
  const checked = capture((log) => workCheck(repository, log));
  assert.match(checked, /^passed {3}sh check\.sh \(/m);
  assert.match(checked, /The work can be closed/);

  const shown = capture((log) => closeOnYes(repository, NOW, log));
  const work = parseWork(readFileSync(join(repository, "docs", "work", "0001-join-honsha.md"), "utf8"));
  assert.equal(work.header.get("Status"), "closed");
  assert.match(work.sections.get("Outcome/Verification")?.join("\n") ?? "", /^- `sh check\.sh`: passed$/m);
  // The project has just joined: its first assessment comes next, and the close says so.
  assert.match(
    shown,
    /The project was never assessed for the security and for the quality of the code\. Tell the person that this comes next/,
  );
  for (const hook of ["pre-push", "commit-msg", "pre-commit"])
    assert.ok(existsSync(join(repository, ".git", "hooks", hook)), `${hook} is not in .git/hooks`);
});

test("a check names the lessons that the work wrote, for the person to say which are for other projects too", () => {
  const repository = joinedProject();
  placeShared();
  open(repository, "add-login");
  lessonAdd(
    repository,
    "project",
    "build",
    "Symptom: The build fails in CI.\nCause: No lockfile.\nDo: Commit it.\n",
    TODAY,
    () => {},
  );
  fillWork(repository, "0001-add-login");
  assert.match(
    capture((log) => workCheck(repository, log)),
    /\n\nThe change wrote this lesson:\n- build: The build fails in CI\.\nShow it to the person, and say whether it would hold for other projects too\. Write nothing in a shared folder from here: .+\n\nThe work can be closed: /,
  );
  // On a machine that shares no folder there is nowhere else for a lesson to hold, and the check says nothing of them.
  shareNothing();
  assert.doesNotMatch(
    capture((log) => workCheck(repository, log)),
    /lesson/,
  );
});

test("closing records the verification in one commit of the file alone", () => {
  const repository = joinedProject();
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  const verified = mustGit(repository, "rev-parse", "--short", "HEAD");
  const shown = capture((log) => closeOnYes(repository, NOW, log));

  const work = parseWork(readFileSync(join(repository, "docs", "work", "0001-add-login.md"), "utf8"));
  assert.equal(work.header.get("Status"), "closed");
  assert.equal(work.header.get("Closed"), momentOf(NOW));
  const verification = work.sections.get("Outcome/Verification")?.join("\n") ?? "";
  assert.match(verification, /- `node -e "process\.exit\(0\)"`: passed/);
  // The close ran the gates itself: how long the checks took is one line, after the commands'.
  assert.match(verification, /: passed\n- `verify` took \d+m \d+s, on the machine that ran it\n/);
  assert.equal(verification.split("`verify` took").length, 2, verification);
  assert.match(verification, new RegExp(`Verified on commit ${verified}, ${TODAY}`));
  assert.equal(mustGit(repository, "log", "-1", "--format=%s"), "docs(work): close 0001-add-login");
  assert.equal(mustGit(repository, "show", "--name-only", "--format=", "HEAD"), "docs/work/0001-add-login.md");
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.match(shown, /The person merges work\/0001-add-login into main: you never do/);
  // With no host there is no pull request: no text of one, and no command.
  assert.ok(!existsSync(join(repository, ".git", "honsha", "pull-request")));
  assert.doesNotMatch(shown, /gh pr|merge request/);
  // A project that was never assessed, as one that has just joined, is assessed next, without anyone asking.
  assert.match(
    shown,
    /The project was never assessed for the security and for the quality of the code\. Tell the person that this comes next: when\nthey say that the change is merged, and unless they say no, switch to main, or to its commit where another folder has it\n\(`git switch --detach main`\), and follow the skill `honsha:assessment`\.$/,
  );
});

test("a close says nothing of an assessment where the project holds a report of each kind", () => {
  const repository = joinedProject();
  open(repository, "add-login");
  for (const kind of ["security", "quality"]) {
    mkdirSync(join(repository, "docs", kind), { recursive: true });
    writeFileSync(
      join(repository, "docs", kind, "assessment.md"),
      `# Assessment\n\n- Assessed: ${TODAY}\n- Commit: abcdef1\n`,
    );
  }
  fillWork(repository, "0001-add-login");
  const shown = capture((log) => closeOnYes(repository, NOW, log));
  assert.match(shown, /The person merges work\/0001-add-login into main: you never do\.$/);
});

test("a close says nothing of an assessment that was merged after the work's branch was cut", () => {
  const repository = joinedProject();
  open(repository, "add-login");
  mustGit(repository, "switch", "main");
  for (const kind of ["security", "quality"]) {
    commitFile(repository, `docs/${kind}/assessment.md`, `# Assessment\n\n- Assessed: ${TODAY}\n- Commit: abcdef1\n`);
  }
  mustGit(repository, "switch", "work/0001-add-login");
  fillWork(repository, "0001-add-login");
  const shown = capture((log) => closeOnYes(repository, NOW, log));
  assert.match(shown, /The person merges work\/0001-add-login into main: you never do\.$/);
});

test("closing again does nothing more", () => {
  const repository = joinedProject();
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  closeOnYes(repository, NOW, () => {});
  const closed = mustGit(repository, "rev-parse", "HEAD");
  assert.match(
    capture((log) => closeOnYes(repository, NOW, log)),
    /is closed already/,
  );
  assert.equal(mustGit(repository, "rev-parse", "HEAD"), closed);
});

test("where the repository has a host, closing pushes the branch and says how the change is proposed", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  mustGit(repository, "remote", "add", "origin", remote);
  mustGit(repository, "push", "origin", "main");
  // A title with the signs that a shell reads: on the line it is between single quotes, where none of them is read.
  // An apostrophe ends such quotes, a typographic one in PowerShell alone, and stands between double ones.
  const title = `Don't say \`gh pr merge\` or $(x) to "login", it${String.fromCodePoint(0x2019)}s done`;
  workNew(repository, { slug: "add-login", lane: "quick", title, now: NOW }, () => {});
  fillWork(repository, "0001-add-login");
  const shown = capture((log) => closeOnYes(repository, NOW, log));

  assert.equal(
    mustGit(remote, "--git-dir=.", "rev-parse", "refs/heads/work/0001-add-login"),
    mustGit(repository, "rev-parse", "HEAD"),
  );
  assert.match(shown, /pushed {3}work\/0001-add-login/);
  // The pull request's text is a file in the plugin's folder inside git's own, named by its whole path.
  const body = join(repository, ".git", "honsha", "pull-request", "0001-add-login.md");
  const quotedTitle = `'0001 Don'"'"'t say \`gh pr merge\` or $(x) to "login", it'"${String.fromCodePoint(0x2019)}"'s done'`;
  const options = `--title=${quotedTitle} --body-file='${body.replaceAll("\\", "/")}'`;
  const create = `gh pr create --base main --head work/0001-add-login ${options}`;
  const edit = `gh pr edit work/0001-add-login ${options}`;
  assert.ok(shown.includes(`Open the pull request:\n  ${create}\n`), shown);
  assert.ok(
    shown.includes(
      `Where the branch's pull request is open already, as after a reopen, give it the new text instead:\n  ${edit}\n`,
    ),
    shown,
  );
  // The shell guard lets the session run them, in `sh` and in PowerShell.
  for (const line of [create, edit]) {
    for (const powershell of [false, true]) {
      const attempt = { line, branch: "work/0001-add-login", defaultBranch: "main", powershell };
      assert.equal(shellRefusal(attempt), null, line);
    }
  }
  // It holds the path of the work's file and the outcome as the close committed it, and nothing else of the file.
  const committed = mustGit(repository, "show", "HEAD:docs/work/0001-add-login.md");
  assert.equal(
    readFileSync(body, "utf8"),
    `The work's file, with what was asked and the plan: \`docs/work/0001-add-login.md\`.\n\n${committed.slice(committed.indexOf("## Outcome"))}\n`,
  );

  // In a worktree the text is in the worktree's own folder inside git's.
  const tree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "next", tree, "main");
  workNew(tree, { slug: "next", lane: "quick", now: NOW }, () => {});
  fillWork(tree, "0002-next");
  const fromTree = /--body-file='([^']+)'/.exec(capture((log) => closeOnYes(tree, NOW, log)))?.[1] ?? "";
  assert.match(fromTree, /^[^\\]*\/\.git\/worktrees\/tree\/honsha\/pull-request\/0002-next\.md$/);
  assert.match(
    readFileSync(fromTree, "utf8"),
    /^The work's file, with what was asked and the plan: `docs\/work\/0002-next\.md`\.\n\n## Outcome\n/,
  );
});

test("the lines that the close prints give gh the title and the path as they are, run in sh", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  mustGit(repository, "remote", "add", "origin", remote);
  mustGit(repository, "push", "origin", "main");
  // The text of the pull request is in the worktree's folder inside git's, which takes the name of the worktree's own.
  const tree = join(temporaryFolder(), "person's");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "next", tree, "main");
  const title = `Don't say \`gh pr merge\` or $(x) to "login", it${String.fromCodePoint(0x2019)}s done'`;
  workNew(tree, { slug: "add-login", lane: "quick", title, now: NOW }, () => {});
  fillWork(tree, "0001-add-login");
  const shown = capture((log) => closeOnYes(tree, NOW, log));

  const body = join(stateFolder(tree), "pull-request", "0001-add-login.md").replaceAll("\\", "/");
  assert.match(body, /person's\/honsha/);
  const lines = shown.split("\n").filter((line) => line.startsWith("  gh pr "));
  assert.equal(lines.length, 2, shown);
  for (const line of lines) {
    const run = runVerify(tree, [`gh() { printf '%s\\n' "$@"; }; ${line.trim()}`], () => {});
    // The log opens with a line of its own.
    const given = readFileSync(run.logFile, "utf8").split("\n").slice(1, -1);
    assert.deepEqual(given.slice(-2), [`--title=0001 ${title}`, `--body-file=${body}`], line);
  }
});

test("a work starts from where the host has the default branch, which follows the person's merge there", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  mustGit(repository, "remote", "add", "origin", remote);
  mustGit(repository, "push", "origin", "main");
  // What the person merges on the host reaches it from elsewhere.
  const elsewhere = temporaryFolder();
  mustGit(elsewhere, "clone", remote, ".");
  commitFile(elsewhere, "merged.txt", "one\n");
  mustGit(elsewhere, "push", "origin", "main");

  assert.ok(open(repository, "add-login").includes("updated  main to origin/main"));
  assert.ok(existsSync(join(repository, "merged.txt")));

  // Where the two have parted, the person brings them together.
  mustGit(repository, "switch", "main");
  commitFile(repository, "local.txt", "one\n");
  commitFile(elsewhere, "more.txt", "one\n");
  mustGit(elsewhere, "push", "origin", "main");
  // The folder that has the branch is named: from a worktree it is another one.
  assert.throws(
    () => open(repository, "next"),
    /main is 1 commit behind origin\/main and cannot simply follow it, in .+: tell the person/,
  );
  assert.equal(mustGit(repository, "branch", "--show-current"), "main");
});

test("from a worktree the default branch follows the host in the folder that has it, or by its name where none has", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  mustGit(repository, "remote", "add", "origin", remote);
  mustGit(repository, "push", "origin", "main");
  const tree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "session", tree);
  const elsewhere = temporaryFolder();
  mustGit(elsewhere, "clone", remote, ".");
  commitFile(elsewhere, "merged.txt", "one\n");
  mustGit(elsewhere, "push", "origin", "main");

  assert.ok(open(tree, "add-login").includes("updated  main to origin/main"));
  assert.ok(existsSync(join(repository, "merged.txt")), "the folder that has the default branch did not follow");
  assert.ok(existsSync(join(tree, "merged.txt")), "the work started behind the host");

  // What the folder that has the branch cannot follow is the person's to sort out there: the refusal names the folder.
  commitFile(elsewhere, "merged.txt", "two\n");
  mustGit(elsewhere, "push", "origin", "main");
  writeFileSync(join(repository, "merged.txt"), "the person's\n");
  const other = join(temporaryFolder(), "other");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "other", other);
  assert.throws(
    () => open(other, "next"),
    new RegExp(`main is 1 commit behind origin/main and cannot simply follow it, in .*${basename(repository)}: tell`),
  );
  assert.equal(mustGit(other, "branch", "--show-current"), "other");
  assert.equal(readFileSync(join(repository, "merged.txt"), "utf8"), "the person's\n");
  mustGit(repository, "checkout", "--", "merged.txt");

  // No folder has the default branch taken out: its name alone moves.
  mustGit(repository, "switch", "--detach");
  commitFile(elsewhere, "more.txt", "one\n");
  mustGit(elsewhere, "push", "origin", "main");
  const loose = join(temporaryFolder(), "loose");
  mustGit(repository, "worktree", "add", "--quiet", "--detach", loose);
  assert.ok(open(loose, "next").includes("updated  main to origin/main"));
  assert.equal(mustGit(repository, "rev-parse", "main"), mustGit(repository, "rev-parse", "origin/main"));
  assert.ok(existsSync(join(loose, "more.txt")));
  assert.ok(!existsSync(join(repository, "more.txt")), "a folder that is on no branch was moved");
});

test("a push that fails leaves the work closed, and closing again pushes it", () => {
  const remote = temporaryFolder();
  const repository = joinedProject({ verify: [PASSES], provider: "other" });
  mustGit(repository, "remote", "add", "origin", remote);
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  assert.throws(() => closeOnYes(repository, NOW, () => {}), /the work is closed, and its push failed/);
  // The pull request's text is written before the push, and again at each close.
  const body = join(repository, ".git", "honsha", "pull-request", "0001-add-login.md");
  assert.match(readFileSync(body, "utf8"), /\n\n## Outcome\n[^]*Verified on commit/);
  writeFileSync(body, "stale\n");

  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const shown = capture((log) => closeOnYes(repository, NOW, log));
  assert.match(shown, /is closed already/);
  assert.match(shown, /pushed {3}work\/0001-add-login/);
  assert.match(readFileSync(body, "utf8"), /\n\n## Outcome\n[^]*Verified on commit/);
  // A host that the plugin has no command for is told the same text.
  assert.ok(
    shown.includes(
      `Tell the person to open the pull request on the repository's host, with the text of ${body.replaceAll("\\", "/")}; where one is open already, as after a reopen, to give it that text instead.`,
    ),
    shown,
  );
});

test("a push that the remote refuses at the close shows what was said without the credentials of an address", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  // The remote's own hook refuses every push, with an address in its line. Git takes the credentials out of the
  // address that it tried itself, and hands on what a remote says as it is: this is the line that the close mends.
  writeFileSync(
    join(remote, "hooks", "pre-receive"),
    '#!/bin/sh\necho "refused: read https://user:made-up-word@example.invalid/rules first" >&2\nexit 1\n',
    { mode: 0o755 },
  );
  const repository = joinedProject({ verify: [PASSES], provider: "other" });
  mustGit(repository, "remote", "add", "origin", remote);
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  assert.throws(
    () => closeOnYes(repository, NOW, () => {}),
    (error: Error) => {
      assert.match(error.message, /the work is closed, and its push failed/);
      assert.match(error.message, /refused: read https:\/\/example\.invalid\/rules first/);
      assert.doesNotMatch(error.message, /made-up-word|user:/);
      return true;
    },
  );
});

test("a reopened work that closes again gives its pull request the text with the new verification", () => {
  const remote = temporaryFolder();
  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const repository = joinedProject({ verify: [PASSES], provider: "other" });
  mustGit(repository, "remote", "add", "origin", remote);
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  const first = mustGit(repository, "rev-parse", "--short", "HEAD");
  closeOnYes(repository, NOW, () => {});
  const body = join(repository, ".git", "honsha", "pull-request", "0001-add-login.md");
  assert.match(readFileSync(body, "utf8"), new RegExp(`Verified on commit ${first}, ${TODAY}`));

  workReopen(repository, NOW, () => {});
  commitFile(repository, "more.txt", "more\n");
  mustGit(repository, "commit", "--all", "--message", "reopen");
  const second = mustGit(repository, "rev-parse", "--short", "HEAD");
  closeOnYes(repository, LATER, () => {});
  const text = readFileSync(body, "utf8");
  assert.match(text, new RegExp(`Verified on commit ${second}, 2026-12-08`));
  assert.doesNotMatch(text, new RegExp(`Verified on commit ${first}`));
});

/** What the check says of a work that can be closed, in a project of this profile whose host answers so. */
function checkedIn(profile: object, readers: Readers = "some"): string {
  const repository = joinedProject({ verify: [PASSES], ...profile });
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  return capture((log) => workCheck(repository, log, () => readers));
}

test("a check that passed has the work closed at once, and has it wait for a yes where the push may show it to anyone", () => {
  const atOnce = /^The work can be closed: run `honsha work close`, then tell the person /m;
  assert.match(checkedIn({ provider: "none" }), atOnce);
  assert.match(checkedIn({ provider: "none", public: true }), atOnce);
  assert.match(checkedIn({ provider: "other", public: false }), atOnce);
  assert.match(checkedIn({ provider: "github", public: false }), atOnce);
  assert.match(checkedIn({ provider: "github" }), atOnce);
  // The host answers for a repository that was made public since the profile was written, and where it cannot be asked
  // the push waits too.
  for (const said of [
    checkedIn({ provider: "other", public: true }),
    checkedIn({ provider: "other" }),
    checkedIn({ provider: "github", public: false }, "anyone"),
    checkedIn({ provider: "github", public: false }, { unknown: "no answer" }),
  ]) {
    assert.match(said, /^The work can be closed\. Its push would show it: .*\bany(?:one|body) c(?:an|ould)/m);
    assert.match(said, /^Tell the person .*, and stop:\n`honsha work close` is run on their yes\.$/m);
  }
});
