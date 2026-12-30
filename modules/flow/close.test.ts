import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { mustGit } from "../../base/git.ts";
import { stateFolder } from "../../base/project.ts";
import type { Readers } from "../../base/readers.ts";
import {
  commitFile,
  givenOrigin,
  isolateGit,
  joinedProject,
  newSharedHolder,
  shareNothing,
  temporaryFolder,
  temporaryOrigin,
  temporaryRepository,
} from "../../base/testing.ts";
import { allModules } from "../../base/registry.ts";
import { hostOf, hostRefusal } from "../../base/host.ts";
import { commandsIn } from "../../base/shell-line.ts";
import { lessonAdd } from "../lessons/lesson.ts";
import { recordReport, reviewAndCheck } from "../review/testing.ts";
import { init } from "../setup/init.ts";
import { runVerify } from "../quality/run.ts";
import { workCheck, workReopen } from "./close.ts";
import { workNew } from "./open.ts";
import { closeOnYes, fillWork } from "./testing.ts";
import { momentOf } from "../../base/days.ts";
import { parseWork } from "./work-file.ts";
import { capture, open, LATER, NOW, PASSES } from "./work-testing.ts";
import { mock, test } from "node:test";

isolateGit();

const TODAY = "2026-12-06";
test("a repository with no file of Node.js joins, and its first work closes on a check that `sh` runs", () => {
  const repository = temporaryRepository();
  commitFile(repository, "main.py", 'print("hello")\n');
  commitFile(repository, "check.sh", "test -f main.py\n");
  init(repository, () => {});
  writeFileSync(join(repository, "honsha.json"), `${JSON.stringify({ verify: ["sh check.sh"] })}\n`);
  open(repository, "join-honsha", "standard");
  fillWork(repository, "0001-join-honsha");
  for (const name of ["architecture", "conventions", "data-model", "vision"])
    writeFileSync(join(repository, "docs", "project", `${name}.md`), `# ${name}\n\nWhat holds here.\n`);
  mustGit(repository, "commit", "--all", "--message", "docs: describe the project");
  reviewAndCheck(repository, () => {});
  const read = mustGit(repository, "rev-parse", "HEAD").slice(0, 10);
  recordReport(repository, "reviewer", `pass ${read}\n\n## Criteria\n\n1. met — main.py:1\n`, () => {});
  recordReport(repository, "security-reviewer", `pass ${read}\n\n## Findings\n\nnone\n`, () => {});
  const checked = capture((log) => workCheck(repository, log));
  assert.match(checked, /^passed {3}sh check\.sh \(/m);
  assert.match(checked, /The work can be closed/);

  const shown = capture((log) => closeOnYes(repository, NOW, log));
  const work = parseWork(readFileSync(join(repository, "docs", "work", "0001-join-honsha.md"), "utf8"));
  assert.equal(work.header.get("Status"), "closed");
  assert.match(work.sections.get("Outcome/Verification")?.join("\n") ?? "", /^- `sh check\.sh`: passed$/m);
  assert.match(
    shown,
    /The project was never assessed for the security and for the quality of the code\. Tell the person that this comes next/,
  );
  for (const hook of ["pre-push", "commit-msg", "pre-commit"])
    assert.ok(existsSync(join(repository, ".git", "hooks", hook)), `${hook} is not in .git/hooks`);
});

test("a check names the lessons that the work wrote, for the person to say which are for other projects too", () => {
  const repository = joinedProject();
  newSharedHolder();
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
  // With no shared folder there is nowhere else for a lesson to hold.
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
  assert.match(verification, /: passed\n- `verify` took \d+m \d+s, on the machine that ran it\n/);
  assert.equal(verification.split("`verify` took").length, 2, verification);
  assert.match(verification, new RegExp(`Verified on commit ${verified} by .*, and closed on ${TODAY} `));
  assert.equal(mustGit(repository, "log", "-1", "--format=%s"), "docs(work): close 0001-add-login");
  assert.equal(mustGit(repository, "show", "--name-only", "--format=", "HEAD"), "docs/work/0001-add-login.md");
  assert.equal(mustGit(repository, "status", "--porcelain"), "");
  assert.match(shown, /The person merges work\/0001-add-login into main: you never do/);
  assert.doesNotMatch(shown, /honsha work wait/);
  // With no host there is no pull request.
  assert.ok(!existsSync(join(repository, ".git", "honsha", "pull-request")));
  assert.doesNotMatch(shown, /gh pr|merge request/);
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
  const remote = temporaryOrigin();
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  givenOrigin(repository, remote);
  // It holds what a shell would read, and both apostrophes that end single quotes: the typographic one does so in
  // PowerShell alone.
  const title = `Don't say \`gh pr merge\` or $(x) to "login", it${String.fromCodePoint(0x2019)}s done`;
  workNew(repository, { slug: "add-login", lane: "quick", title, now: NOW }, () => {});
  fillWork(repository, "0001-add-login");
  const shown = capture((log) => closeOnYes(repository, NOW, log));

  assert.equal(
    mustGit(remote, "--git-dir=.", "rev-parse", "refs/heads/work/0001-add-login"),
    mustGit(repository, "rev-parse", "HEAD"),
  );
  assert.match(shown, /pushed {3}work\/0001-add-login/);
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
  assert.match(
    shown,
    /\n {2}gh pr edit .+\nOnce it is open, run `honsha work wait` in the background, .+ end your turn: .+ ask nobody whether .+\nThe person merges /,
  );
  assert.match(
    shown,
    /Tell the person that this comes next: once\nthe change is merged, and unless they say no, switch/,
  );
  const program = hostOf({ provider: "github" })?.program;
  assert.ok(program !== undefined);
  for (const line of [create, edit]) {
    const commands = commandsIn(line);
    assert.ok(typeof commands !== "string", line);
    assert.equal(
      hostRefusal(program, commands, () => null),
      null,
      line,
    );
  }
  const committed = mustGit(repository, "show", "HEAD:docs/work/0001-add-login.md");
  assert.equal(
    readFileSync(body, "utf8"),
    `The work's file, with what was asked and the plan: \`docs/work/0001-add-login.md\`.\n\n${committed.slice(committed.indexOf("## Outcome"))}\n`,
  );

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
  const remote = temporaryOrigin();
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  givenOrigin(repository, remote);
  // Git names its own folder for a worktree after the worktree's, so the apostrophe reaches the path of the text.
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
  const remote = temporaryOrigin();
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  givenOrigin(repository, remote);
  const elsewhere = temporaryFolder();
  mustGit(elsewhere, "clone", remote, ".");
  commitFile(elsewhere, "merged.txt", "one\n");
  mustGit(elsewhere, "push", "origin", "main");

  assert.ok(open(repository, "add-login").includes("updated  main to origin/main"));
  assert.ok(existsSync(join(repository, "merged.txt")));

  mustGit(repository, "switch", "main");
  commitFile(repository, "local.txt", "one\n");
  commitFile(elsewhere, "more.txt", "one\n");
  mustGit(elsewhere, "push", "origin", "main");
  assert.throws(
    () => open(repository, "next"),
    /main is 1 commit behind origin\/main and cannot simply follow it, in .+: tell the person/,
  );
  assert.equal(mustGit(repository, "branch", "--show-current"), "main");
});

test("from a worktree the default branch follows the host in the folder that has it, or by its name where none has", () => {
  const remote = temporaryOrigin();
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  givenOrigin(repository, remote);
  const tree = join(temporaryFolder(), "tree");
  mustGit(repository, "worktree", "add", "--quiet", "-b", "session", tree);
  const elsewhere = temporaryFolder();
  mustGit(elsewhere, "clone", remote, ".");
  commitFile(elsewhere, "merged.txt", "one\n");
  mustGit(elsewhere, "push", "origin", "main");

  assert.ok(open(tree, "add-login").includes("updated  main to origin/main"));
  assert.ok(existsSync(join(repository, "merged.txt")), "the folder that has the default branch did not follow");
  assert.ok(existsSync(join(tree, "merged.txt")), "the work started behind the host");

  // The person's uncommitted file keeps their folder from following.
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
  const body = join(repository, ".git", "honsha", "pull-request", "0001-add-login.md");
  assert.match(readFileSync(body, "utf8"), /\n\n## Outcome\n[^]*Verified on commit/);
  writeFileSync(body, "stale\n");

  mustGit(remote, "init", "--bare", "--initial-branch", "main");
  const shown = capture((log) => closeOnYes(repository, NOW, log));
  assert.match(shown, /is closed already/);
  assert.match(shown, /pushed {3}work\/0001-add-login/);
  assert.match(readFileSync(body, "utf8"), /\n\n## Outcome\n[^]*Verified on commit/);
  assert.ok(
    shown.includes(
      `Tell the person to open the pull request on the repository's host, with the text of ${body.replaceAll("\\", "/")}; where one is open already, as after a reopen, to give it that text instead.`,
    ),
    shown,
  );
  assert.doesNotMatch(shown, /honsha work wait/);
});

test("a push that the remote refuses at the close shows what was said without the credentials of an address", () => {
  const remote = temporaryOrigin();
  // Git takes the credentials out of the address that it tried itself, but passes on what a remote says as it is.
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
  const remote = temporaryOrigin();
  const repository = joinedProject({ verify: [PASSES], provider: "other" });
  givenOrigin(repository, remote);
  open(repository, "add-login");
  fillWork(repository, "0001-add-login");
  const first = mustGit(repository, "rev-parse", "--short", "HEAD");
  closeOnYes(repository, NOW, () => {});
  const body = join(repository, ".git", "honsha", "pull-request", "0001-add-login.md");
  assert.match(readFileSync(body, "utf8"), new RegExp(`Verified on commit ${first} by .*, and closed on ${TODAY} `));

  workReopen(repository, NOW, () => {});
  commitFile(repository, "more.txt", "more\n");
  mustGit(repository, "commit", "--all", "--message", "reopen");
  const second = mustGit(repository, "rev-parse", "--short", "HEAD");
  closeOnYes(repository, LATER, () => {});
  const text = readFileSync(body, "utf8");
  assert.match(text, new RegExp(`Verified on commit ${second} by .*, and closed on 2026-12-08 `));
  assert.doesNotMatch(text, new RegExp(`Verified on commit ${first}`));
});

const [NO_HOST, CLOSED_TO_ALL, OPEN_TO_ALL] = [
  { provider: "none" },
  { provider: "other", public: false },
  { provider: "other", public: true },
];

/** The scan for secrets answers as `scanned` says, since a machine may lack the scanner. */
function checkedIn(
  profile: object,
  readers: Readers = "some",
  { lane = "quick", asksMore = false, scanned = true, ahead = false } = {},
): string {
  const repository = joinedProject({ verify: [PASSES], modulesOff: ["review"], ...profile });
  givenOrigin(repository, temporaryOrigin());
  if (ahead) commitFile(repository, "unsent.txt", "one\n");
  open(repository, "add-login", lane);
  fillWork(repository, "0001-add-login");
  if (asksMore) {
    const file = join(repository, "docs/work/0001-add-login.md");
    writeFileSync(file, readFileSync(file, "utf8").replace("1. It is done.", "1. It is begun."));
    mustGit(repository, "commit", "--all", "--message", "docs(work): ask for less");
  }
  const gate = allModules()
    .flatMap(({ gates }) => gates ?? [])
    .find(({ name }) => name === "secrets");
  assert.ok(gate);
  const answer = { line: "", problem: null, packed: [], proves: [], ...(scanned ? { readForSecrets: true } : {}) };
  const scan = mock.method(gate, "run", () => answer);
  try {
    return capture((log) => workCheck(repository, log, () => readers));
  } finally {
    scan.mock.restore();
  }
}

const CLOSES = /^(?:The work can be closed: |Where none holds, )run `honsha work close`, then tell the person /m;
const OF_OTHERS = /^- the change holds what others wrote, even in part, or answers others' words, such as an issue$/m;
const OF_A_HOLE =
  /^- the change corrects a hole that the default branch has now and that somebody else could use against the project or whoever runs that version, and .*\bany(?:one|body) c(?:an|ould)/m;
const NO_HOLE =
  /\. No such hole is one that this work brought in itself, a weak point, one that the person accepted and nothing opened again, or a known vulnerability of a dependency$/m;
const OF_WHAT_WAS_FOUND =
  /^- the work holds what a review or an assessment found of the security, and not its count alone$/m;
const STOPS = /, and stop: run `honsha work close` once they say yes\.$/m;

test("a check that passed has the work closed with no further yes, in each lane and whoever can read the repository", () => {
  for (const lane of ["quick", "standard", "planned"])
    for (const profile of [NO_HOST, CLOSED_TO_ALL, OPEN_TO_ALL])
      assert.match(checkedIn(profile, "some", { lane }), CLOSES, `${lane} ${JSON.stringify(profile)}`);
});

test("before a push the check names what waits for a yes: what others wrote, and a hole where anyone may read the correction", () => {
  const nowhere = checkedIn({ ...NO_HOST, public: true });
  assert.doesNotMatch(nowhere, /others wrote|the security|once they say yes/);
  assert.doesNotMatch(nowhere, /corrects a hole/);
  for (const said of [checkedIn(CLOSED_TO_ALL), checkedIn({ provider: "github" })]) {
    assert.match(said, OF_OTHERS);
    assert.doesNotMatch(said, /the security/);
    assert.doesNotMatch(said, /corrects a hole/);
    assert.match(said, STOPS);
  }
  // The host is believed over the profile, which may be older than the day the repository was made public.
  for (const said of [
    checkedIn(OPEN_TO_ALL),
    checkedIn({ provider: "other" }),
    checkedIn({ provider: "github", public: false }, "anyone"),
    checkedIn({ provider: "github", public: false }, { unknown: "no answer" }),
  ]) {
    assert.match(said, OF_OTHERS);
    assert.match(said, OF_A_HOLE);
    assert.match(said, NO_HOLE);
    assert.match(said, OF_WHAT_WAS_FOUND);
    assert.match(said, STOPS);
  }
});

const SHOWS_THE_CHANGE =
  /^What has changed in what the work asks waits for no yes of its own: show the person those lines, as they stand under "What the work asks has changed since its plan was approved", in the message that says that the change waits for their merge\.$/m;

test("a work that asks something else than its approved plan closes at once, and its changed lines are shown with it", () => {
  const more = { lane: "standard", asksMore: true };
  for (const profile of [NO_HOST, CLOSED_TO_ALL, OPEN_TO_ALL]) {
    const said = checkedIn(profile, "some", more);
    assert.match(said, /^ {2}- 1\. It is done\.\n {2}\+ 1\. It is begun\.$/m);
    assert.match(said, CLOSES);
    assert.match(said, SHOWS_THE_CHANGE);
    assert.doesNotMatch(said, /^- what it asks/m);
    assert.doesNotMatch(checkedIn(profile), SHOWS_THE_CHANGE);
  }
});

test("a work whose text changed still waits for a yes where another case holds, and its changed lines are shown", () => {
  const said = checkedIn(OPEN_TO_ALL, "some", { lane: "standard", asksMore: true, scanned: false });
  assert.match(said, /^- no scanner read for secrets all the commits that it pushes, /m);
  assert.match(said, STOPS);
  assert.doesNotMatch(said, CLOSES);
  assert.match(said, SHOWS_THE_CHANGE);
});

test("commits that go out and no scanner read for secrets wait for a yes where anyone may read them, and nowhere else", () => {
  const UNREAD = /^- no scanner read for secrets all the commits that it pushes, /m;
  const withoutScan = (profile: object): string[] => [
    checkedIn(profile, "some", { scanned: false }),
    checkedIn({ ...profile, modulesOff: ["review", "security"] }),
    checkedIn(profile, "some", { ahead: true }),
  ];
  for (const said of withoutScan(OPEN_TO_ALL)) {
    assert.match(
      said,
      /^- no scanner read for secrets all the commits that it pushes, and anyone can read this repository/m,
    );
    assert.match(said, STOPS);
    assert.doesNotMatch(said, CLOSES);
  }
  for (const said of [NO_HOST, CLOSED_TO_ALL].flatMap(withoutScan)) {
    assert.match(said, CLOSES);
    assert.doesNotMatch(said, UNREAD);
  }
  assert.doesNotMatch(checkedIn(OPEN_TO_ALL), UNREAD);
});
