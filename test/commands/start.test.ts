import assert from "node:assert/strict";
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fullSizeItem, intentOf, run, start } from "../../src/commands/start.ts";
import { itemBranch } from "../../src/commands/start/place.ts";
import { BUDGET } from "../../src/lib/budgets.ts";
import { buildContext } from "../../src/lib/context.ts";
import { CliError, EXIT } from "../../src/lib/errors.ts";
import { runOk } from "../../src/lib/exec.ts";
import { currentBranch } from "../../src/lib/git.ts";
import { MAX_INTENT_CHARS, readWorkItem, type WorkItem } from "../../src/lib/state.ts";
import { makeRepo, makeTempDir, type TestRepo } from "../helpers/repo.ts";
import { fakeGitHub, NOW, type FakeState } from "./start-pr/fake-github.ts";

const ISSUE = { title: "Add a thing", body: "Users can do the thing.\r\n", author: "owner-a" };
const GITHUB: FakeState = { agent: "agent-bot", admins: ["owner-a"], writers: ["outsider"], issue: ISSUE };

/** A repository with a bare origin, whose main moved on after the last fetch. */
function withOrigin(t: TestContext): TestRepo {
  const repo = makeRepo(t);
  const bare = makeTempDir(t);
  runOk("git", ["init", "--quiet", "--bare", "--initial-branch=main", bare]);
  repo.git("remote", "add", "origin", bare);
  repo.git("push", "--quiet", "origin", "main");
  const stale = repo.git("rev-parse", "HEAD").trim();
  repo.git("switch", "--quiet", "--create", "later");
  repo.commit({ "later.md": "on origin only\n" });
  repo.git("push", "--quiet", "origin", "later:main");
  repo.git("switch", "--quiet", "main");
  repo.git("branch", "--quiet", "-D", "later");
  repo.git("update-ref", "refs/remotes/origin/main", stale);
  return repo;
}

function linkedWorktree(t: TestContext, repo: TestRepo, ...how: string[]): string {
  const dir = path.join(makeTempDir(t), "wt");
  repo.git("worktree", "add", "--quiet", ...how, dir);
  return dir;
}

test("in the main checkout on the default branch, the item gets a new branch and worktree from the fetched default branch", async (t) => {
  const repo = withOrigin(t);
  const github = fakeGitHub(GITHUB);
  assert.equal(await start(repo.dir, "org/kit#7", { asked: false }, github.io), EXIT.ok);

  const dir = path.join(realpathSync.native(repo.dir), ".claude", "worktrees", "item-7-add-a-thing");
  assert.equal(currentBranch(dir), "item/7-add-a-thing");
  assert.ok(existsSync(path.join(dir, "later.md")), "the worktree starts from origin's main as fetched now");
  assert.equal(currentBranch(repo.dir), "main");
  assert.equal(readWorkItem(repo.dir), undefined, "the main checkout holds no item");
  assert.deepEqual(readWorkItem(dir), {
    repo: "org/kit",
    number: 7,
    title: "Add a thing",
    url: "https://github.com/org/kit/issues/7",
    author: "owner-a",
    approval: "wrote",
    intent: "Users can do the thing.",
    branch: "item/7-add-a-thing",
    startedAt: NOW.toISOString(),
  });
  assert.match(github.output(), /Approval: written by owner-a\.\nNew branch item\/7-add-a-thing in a new worktree\. Work only there: cd "/);
});

test("a session already on its own branch keeps it, and running start again refreshes the same item", async (t) => {
  const repo = makeRepo(t);
  const dir = linkedWorktree(t, repo, "-b", "claude/session-a");
  const github = fakeGitHub(GITHUB);
  await start(dir, "org/kit#7", { asked: false }, github.io);
  assert.equal(currentBranch(dir), "claude/session-a");
  assert.equal(readWorkItem(dir)?.branch, "claude/session-a");
  assert.equal(readWorkItem(repo.dir), undefined);

  const again = fakeGitHub({ ...GITHUB, issue: { ...ISSUE, title: "Add a better thing" } });
  await start(dir, "org/kit#7", { asked: false }, { ...again.io, now: () => new Date("2027-01-01T00:00:00Z") });
  assert.equal(readWorkItem(dir)?.title, "Add a better thing");
  assert.equal(readWorkItem(dir)?.startedAt, NOW.toISOString());
  await assert.rejects(start(dir, "org/kit#8", { asked: false }, fakeGitHub(GITHUB).io), /already holds the work item org\/kit#7/);
});

test("a linked worktree on a detached HEAD gets the item's branch in place", async (t) => {
  const repo = makeRepo(t);
  const dir = linkedWorktree(t, repo, "--detach");
  await start(dir, "org/kit#7", { asked: false }, fakeGitHub(GITHUB).io);
  assert.equal(currentBranch(dir), "item/7-add-a-thing");
  assert.equal(readWorkItem(dir)?.branch, "item/7-add-a-thing");
});

test("an issue nobody with admin rights wrote or approved is refused, and nothing is written", async (t) => {
  const repo = makeRepo(t);
  repo.git("switch", "--quiet", "--create", "work");
  const outsider = { ...GITHUB, issue: { ...ISSUE, author: "outsider" }, thumbsUp: ["outsider", "stranger"] };
  await assert.rejects(start(repo.dir, "org/kit#7", { asked: false }, fakeGitHub(outsider).io), (error) => {
    assert.ok(error instanceof CliError && error.code === EXIT.failed);
    assert.match(error.message, /org\/kit#7 is not approved for work: outsider wrote it/);
    return true;
  });
  assert.equal(readWorkItem(repo.dir), undefined);
});

test("a 👍 from an admin approves an issue the agent wrote; the agent's own rights and 👍 never count", async (t) => {
  const repo = makeRepo(t);
  repo.git("switch", "--quiet", "--create", "work");
  // Even an agent account wrongly made admin does not approve its own issue.
  const agentAdmin = { ...GITHUB, admins: ["owner-a", "agent-bot"], issue: { ...ISSUE, author: "agent-bot" }, thumbsUp: ["agent-bot"] };
  await assert.rejects(start(repo.dir, "org/kit#7", { asked: false }, fakeGitHub(agentAdmin).io), /not approved/);

  const github = fakeGitHub({ ...agentAdmin, thumbsUp: ["agent-bot", "outsider", "owner-a"] });
  await start(repo.dir, "org/kit#7", { asked: false }, github.io);
  assert.match(github.output(), /Approval: a 👍 from owner-a\./);
  assert.equal(readWorkItem(repo.dir)?.author, "agent-bot");
  assert.equal(readWorkItem(repo.dir)?.approval, "thumbs-up");
});

test("--asked takes the person's request in the session as the approval, without asking GitHub", async (t) => {
  const repo = makeRepo(t);
  repo.git("switch", "--quiet", "--create", "work");
  const github = fakeGitHub({ ...GITHUB, issue: { ...ISSUE, author: "agent-bot" } });
  await start(repo.dir, "org/kit#7", { asked: true }, github.io);
  assert.deepEqual(github.calls.map((call) => call.args[0]), ["issue"]);
  assert.match(github.output(), /Approval: the person's request in a session \(--asked\)\./);
  assert.equal(readWorkItem(repo.dir)?.approval, "asked");
});

test("a closed issue and a malformed target are refused", async (t) => {
  const repo = makeRepo(t);
  const closed = { ...GITHUB, issue: { ...ISSUE, state: "CLOSED" as const } };
  await assert.rejects(start(repo.dir, "org/kit#7", { asked: true }, fakeGitHub(closed).io), /is closed/);
  for (const target of ["org/kit", "kit#7", "org/kit#0", "https://github.com/org/kit/issues/7"]) {
    await assert.rejects(start(repo.dir, target, { asked: false }, fakeGitHub(GITHUB).io), (error) => error instanceof CliError && error.code === EXIT.usage);
  }
  await assert.rejects(run([]), (error) => error instanceof CliError && error.code === EXIT.usage);
  await assert.rejects(run(["org/kit#7", "--force"]), (error) => error instanceof CliError && error.code === EXIT.usage);
});

test("the item keeps a body up to GitHub's limit whole; a longer one is refused, as such, before any branch or worktree", async (t) => {
  const repo = makeRepo(t);
  repo.git("switch", "--quiet", "--create", "work");
  const longest = "😀".repeat(65_536);
  assert.equal(longest.length, MAX_INTENT_CHARS);
  await start(repo.dir, "org/kit#7", { asked: false }, fakeGitHub({ ...GITHUB, issue: { ...ISSUE, body: longest } }).io);
  assert.equal(readWorkItem(repo.dir)?.intent, longest);

  const main = makeRepo(t);
  const tooLong = fakeGitHub({ ...GITHUB, issue: { ...ISSUE, body: `${longest}x` } });
  const refusal = /^org\/kit#7: the body is longer than 131072 UTF-16 units, above GitHub's own limit for an issue: shorten it$/;
  await assert.rejects(start(main.dir, "org/kit#7", { asked: false }, tooLong.io), (error) => error instanceof CliError && refusal.test(error.message));
  assert.equal(readWorkItem(main.dir), undefined);
  assert.equal(main.git("branch", "--list", "item/*").trim(), "");
  assert.ok(!existsSync(path.join(main.dir, ".claude", "worktrees")));
});

test("the intent is the issue's whole body, or the title when the body is empty", () => {
  assert.equal(intentOf({ title: "Title", body: " \n" }), "Title");
  assert.equal(intentOf({ title: "Title", body: `  ${"x".repeat(5_000)}\r\nend\r\n` }), `${"x".repeat(5_000)}\nend`);
});

test("control and invisible characters in the issue reach neither the item nor the session's context, and start says so", async (t) => {
  const repo = makeRepo(t);
  repo.git("switch", "--quiet", "--create", "work");
  // A zero-width space, a bidi override, "Ign" in tag characters, two ANSI escapes and a bell.
  const issue = { ...ISSUE, title: "Add a​ thing", body: "Users can \u001b[1mdo\u001b[0m the thing.‮\u{E0049}\u{E0067}\u{E006E}\u0007\r\n" };
  const github = fakeGitHub({ ...GITHUB, issue });
  await start(repo.dir, "org/kit#7", { asked: false }, github.io);
  const item = readWorkItem(repo.dir);
  assert.ok(item);
  assert.equal(item.title, "Add a thing");
  assert.equal(item.intent, "Users can do the thing.");
  assert.doesNotMatch(buildContext({ core: "CORE", decisions: undefined, item }), /\p{Default_Ignorable_Code_Point}/u);
  assert.match(github.output(), /Approval: written by owner-a\.\nThe issue held 14 control or invisible characters \(escapes, zero-width, bidi or the like\), removed from the item: [^\n]*\nWorking here/);
});

test("the full-size item takes, in the context, at least the room of any item start writes", () => {
  const full = fullSizeItem("org/kit");
  assert.equal(full.url, "https://github.com/org/kit/issues/999999");
  assert.equal(full.title.length, 256);
  assert.equal(full.intent.length, BUDGET.intentChars);
  assert.equal(full.branch.length, itemBranch(full.number, "a".repeat(300)).length, "the longest branch start names");
  const size = (item: WorkItem): number => buildContext({ core: "CORE", decisions: undefined, item }).length;
  for (const approval of ["wrote", "thumbs-up", "asked"] as const) assert.ok(size({ ...full, approval }) <= size(full), approval);
  assert.equal(size({ ...full, intent: intentOf({ title: "Title", body: "```".padEnd(5_000, "i") }) }), size(full), "a longer intent");
  const withCode = intentOf({ title: "Title", body: `Run:\n\`\`\`\nhonsha verify\n\`\`\`\n${"x".repeat(5_000)}` });
  assert.ok(size({ ...full, intent: withCode }) <= size(full), "an intent with a Markdown code block");
  // What the context cuts: a title outside the BMP, a longer backtick run, a branch start took as it was.
  assert.ok(size({ ...full, title: "😀".repeat(256) }) <= size(full), "a title of 512 UTF-16 units");
  for (const intent of ["`".repeat(BUDGET.intentChars), `a${"``````".repeat(300)}`])
    assert.ok(size({ ...full, intent }) <= size(full), `${intent.length} chars of backtick runs`);
  assert.equal(size({ ...full, branch: "feature/".padEnd(250, "x") }), size(full), "a branch of 250 chars");
});

test("the context shows a cut title or branch with an ellipsis, a long backtick run as three, and the fence then holds", () => {
  const item: WorkItem = { ...fullSizeItem("org/kit"), title: `${"t".repeat(254)}😀 more`, branch: "b".repeat(60) };
  const intent = "Run ````` then `````` close";
  const text = buildContext({ core: "CORE", decisions: undefined, item: { ...item, intent } });
  assert.ok(text.includes(` "${"t".repeat(254)}…" (`), "no lone surrogate before the ellipsis");
  assert.ok(text.includes(`on branch ${"b".repeat(51)}….`));
  assert.ok(text.includes("\n````\nRun ``` then ``` close\n````"), text);
});

test("branch names: item number and a short ASCII slug of the title", () => {
  assert.equal(itemBranch(7, "Add a thing"), "item/7-add-a-thing");
  assert.equal(itemBranch(12, "Résumé: «quoted» & more!"), "item/12-resume-quoted-more");
  assert.equal(itemBranch(3, "完全"), "item/3");
  assert.equal(itemBranch(4, "a".repeat(80)), `item/4-${"a".repeat(40)}`);
});
