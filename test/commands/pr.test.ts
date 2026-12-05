import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { pr, run } from "../../src/commands/pr.ts";
import { composeBody, readNarrative } from "../../src/commands/pr/body.ts";
import { BUDGET } from "../../src/lib/budgets.ts";
import { CliError, EXIT } from "../../src/lib/errors.ts";
import { runOk, runSync } from "../../src/lib/exec.ts";
import { originRepo } from "../../src/lib/gh.ts";
import { stampKey } from "../../src/lib/git.ts";
import { writeStamp, writeWorkItem, type ReviewDetail, type WorkItem } from "../../src/lib/state.ts";
import { makeRepo, makeTempDir, type TestRepo } from "../helpers/repo.ts";
import { fakeGitHub, type FakeGitHub, type FakeState } from "./start-pr/fake-github.ts";

const BRANCH = "item/7-add-a-thing";
const ITEM: WorkItem = {
  repo: "org/kit",
  number: 7,
  title: "Add a thing",
  url: "https://github.com/org/kit/issues/7",
  author: "owner-a",
  approval: "wrote",
  intent: "Users can do the thing.",
  branch: BRANCH,
  startedAt: "2026-12-02T10:00:00Z",
};
const GITHUB: FakeState = { agent: "agent-bot", admins: ["owner-a"] };
const NARRATIVE = [
  "## What changed",
  "Load takes a strict flag.",
  "## Why",
  "Callers asked for it.",
  "## Documentation",
  "None needed: the flag is internal.",
  "## Risks",
  "Low: one caller.",
  "## Follow-ups",
  "- [ ] Document the flag in the README.",
].join("\n\n");

interface Setup {
  repo: TestRepo;
  bare: string;
}

/** A work item's branch with one commit; origin is a GitHub URL whose pushes go to a local bare repository. */
function setup(t: TestContext, item: WorkItem = ITEM): Setup {
  const repo = makeRepo(t);
  const bare = makeTempDir(t);
  runOk("git", ["init", "--quiet", "--bare", "--initial-branch=main", bare]);
  repo.git("remote", "add", "origin", "https://github.com/org/kit.git");
  repo.git("config", "remote.origin.pushurl", bare);
  repo.git("switch", "--quiet", "--create", BRANCH);
  writeWorkItem(repo.dir, item);
  repo.commit({ "src/a.ts": "export const a = 1;\n" });
  return { repo, bare };
}

function stamp(repo: TestRepo, review: Partial<ReviewDetail> = {}, reviewOk = true): void {
  const key = stampKey(repo.dir);
  const at = "2026-12-02T11:00:00Z";
  const steps = [
    { name: "types", ok: true, summary: "no type errors" },
    { name: "test", ok: true, summary: "12 tests passed" },
  ];
  writeStamp(repo.dir, { kind: "verify", key, at, ok: true, detail: { steps } });
  const head = repo.git("rev-parse", "HEAD").trim();
  const detail = { item: "org/kit#7", rounds: 1, head, areas: ["input"], stacks: ["typescript"], security: false, findings: [], decisions: [], ...review };
  writeStamp(repo.dir, { kind: "review", key, at, ok: reviewOk, detail });
}

/** The body sent with `gh pr create` or `gh pr edit`. */
function bodyOf(github: FakeGitHub): string {
  return github.calls.find((call) => call.args[0] === "pr" && (call.args[1] === "create" || call.args[1] === "edit"))?.input ?? "";
}

const ADMINS = "api --paginate repos/org/kit/collaborators?affiliation=all&permission=admin --jq .[].login";

function remoteHead(bare: string): string | undefined {
  const result = runSync("git", ["rev-parse", "--verify", "--quiet", `refs/heads/${BRANCH}`], { cwd: bare });
  return result.code === 0 ? result.stdout.trim() : undefined;
}

test("pushes the branch and opens the PR with the narrative, the verification, the checklists and the follow-ups", async (t) => {
  const { repo, bare } = setup(t);
  stamp(repo);
  const github = fakeGitHub(GITHUB);
  assert.equal(await pr(repo.dir, NARRATIVE, github.io), EXIT.ok);

  assert.equal(remoteHead(bare), repo.git("rev-parse", "HEAD").trim());
  assert.equal(repo.git("rev-parse", "--abbrev-ref", "@{upstream}").trim(), `origin/${BRANCH}`);
  assert.deepEqual(
    github.calls.map((call) => call.args.join(" ")),
    [
      "repo view org/kit --json visibility",
      `pr list --repo org/kit --head ${BRANCH} --state open --json number,url,title`,
      "api user --jq .login",
      ADMINS,
      `pr create --base main --head ${BRANCH} --title Add a thing --repo org/kit --body-file - --reviewer owner-a`,
    ],
  );
  const body = bodyOf(github);
  assert.ok(body.startsWith("Work item: [org/kit#7](https://github.com/org/kit/issues/7)\nCloses #7\n\n## What changed\n\nLoad takes a strict flag.\n"));
  const headings = [...body.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
  assert.deepEqual(headings, ["What changed", "Why", "Documentation", "How it was verified", "Checklists applied", "Risks", "Open points for the person", "Follow-ups"]);
  assert.match(body, /## Documentation\n\nNone needed: the flag is internal\.\n/);
  assert.match(body, /- `honsha verify` and `honsha review` passed on [0-9a-f]{12}\.\n- types: no type errors\n- test: 12 tests passed\n- review: 1 round, reviewer\./);
  assert.match(body, /## Checklists applied\n\nAreas: input\. Stacks: typescript\./);
  assert.match(body, /## Open points for the person\n\nNone\./);
  assert.ok(body.endsWith("## Follow-ups\n\n- [ ] Document the flag in the README.\n"), "no review finding becomes a follow-up");
  assert.equal(github.output(), "honsha pr: opened https://github.com/org/kit/pull/12\n");
});

test("flags a change to what CI runs and a PR above the line budget, and lists the review's open points", async (t) => {
  const { repo } = setup(t);
  repo.commit({ ".github/workflows/ci.yml": "on: push\n", "honsha.json": "{}\n", "src/big.ts": "x\n".repeat(399) });
  stamp(repo, { rounds: 2, security: true, findings: ["reviewer: [bug] src/a.ts:1 Off by one. Recommendation: use <=."] });
  const github = fakeGitHub(GITHUB);
  await pr(repo.dir, NARRATIVE, github.io);

  const body = bodyOf(github);
  assert.match(body, /Closes #7\n\n## Flags\n\n- Changes to what CI runs or checks: `\.github\/workflows\/ci\.yml`, `honsha\.json`\.\n- 402 changed lines, above the limit of 400\.\n\n## What changed/);
  assert.match(body, /- review: 2 rounds, reviewer and security reviewer\./);
  assert.match(body, /## Open points for the person\n\n- reviewer: \[bug\] src\/a\.ts:1 Off by one\. Recommendation: use <=\.\n\n## Follow-ups/);
  assert.match(github.output(), /flagged: Changes to what CI runs or checks: .*\n {2}flagged: 402 changed lines/);
});

test("lists the findings the last round left, the points for the person and the commits no round reviewed", async (t) => {
  const { repo } = setup(t);
  const reviewed = repo.git("rev-parse", "HEAD").trim();
  repo.commit({ "src/a.ts": "export const a = 2;\n" });
  const head = repo.git("rev-parse", "HEAD").trim().slice(0, 12);
  const findings = ["reviewer: [bug] src/a.ts:1 Off by one.\n Recommendation: use <=."];
  const decisions = ["reviewer: [decision] src/a.ts:1 Name the flag. Recommendation: ask the person."];
  stamp(repo, { rounds: BUDGET.reviewRounds, head: reviewed, findings, decisions });
  const github = fakeGitHub(GITHUB);
  await pr(repo.dir, NARRATIVE, github.io);

  const body = bodyOf(github);
  assert.match(body, new RegExp(`- review: ${BUDGET.reviewRounds} rounds, reviewer\\.`));
  const open = [
    "## Open points for the person\n",
    "- reviewer: [bug] src/a.ts:1 Off by one. Recommendation: use <=.",
    "- reviewer: [decision] src/a.ts:1 Name the flag. Recommendation: ask the person.",
    `- The commits ${reviewed.slice(0, 12)}..${head} were not reviewed: round ${BUDGET.reviewRounds} was the last.`,
    "\n## Follow-ups\n",
    "- [ ] Document the flag in the README.\n",
  ].join("\n");
  assert.ok(body.endsWith(open), body);
});

/** The kit's own files that make a repository the kit (kit-check.ts, isKit). */
const KIT = { ".claude-plugin/plugin.json": "{}\n", "standards/core.md": "# Core\n" };

test("flags a change that grows the kit's code past its quota, of which kit-check only warns", async (t) => {
  const big = { "src/big.ts": `// Why it is big.\n${"x();\n".repeat(BUDGET.kitCodeLines)}`, "test/big.test.ts": "y();\n".repeat(10) };
  const total = BUDGET.kitCodeLines + 1;
  const flag = `The kit's code grows by ${total} lines, past its quota: ${total} of ${BUDGET.kitCodeLines} lines in 2 files of src/ and scripts/ (blank and comment lines not counted).`;
  const kit = setup(t);
  kit.repo.commit({ ...KIT, ...big });
  stamp(kit.repo);
  const github = fakeGitHub(GITHUB);
  await pr(kit.repo.dir, NARRATIVE, github.io);
  assert.ok(bodyOf(github).includes(`\n- ${flag}\n`), bodyOf(github));
  assert.ok(github.output().includes(`flagged: ${flag}\n`));

  // The same code in a repository that is not the kit has no quota.
  const project = setup(t);
  project.repo.commit(big);
  stamp(project.repo);
  const other = fakeGitHub(GITHUB);
  await pr(project.repo.dir, NARRATIVE, other.io);
  assert.doesNotMatch(bodyOf(other), /quota/);
});

test("flags a change to what every session is told or allowed, at any depth for the instruction files", async (t) => {
  const { repo } = setup(t);
  repo.commit({
    ".claude/settings.json": "{}\n",
    "docs/decisions.md": "- 2026-12-03: One decision.\n",
    "docs/notes.md": "Notes.\n",
    "packages/web/AGENTS.md": "Rules.\n",
    "packages/web/CLAUDE.md": "Rules.\n",
    "src/decisions.md": "Not the log.\n",
    "standards/core.md": "# Core\n",
    "standards/areas/input.md": "# Input\n",
  });
  stamp(repo);
  const github = fakeGitHub(GITHUB);
  await pr(repo.dir, NARRATIVE, github.io);

  // A project's own standards/core.md is no session's core: `context` gives the kit's.
  const flag = "Changes to what every session in this repository is told or allowed: `.claude/settings.json`, `docs/decisions.md`, `packages/web/AGENTS.md`, `packages/web/CLAUDE.md`.";
  assert.ok(bodyOf(github).includes(`## Flags\n\n- ${flag}\n\n## What changed`));
  assert.ok(github.output().includes(`flagged: ${flag}\n`));
});

test("in the kit, a change to any file that reaches or binds sessions is flagged: standards, skills, agents, hooks, manifests, rules", async (t) => {
  const kit = setup(t);
  const told = [
    ".claude-plugin/marketplace.json",
    "agents/reviewer.md",
    "hooks/hooks.json",
    "skills/work/SKILL.md",
    "src/commands/host/permissions.ts",
    "standards/areas.json",
    "standards/areas/input.md",
    "standards/hosts/windows.md",
    "standards/stacks/typescript.md",
  ];
  const rules = { "rulesets/typescript/oxlintrc.jsonc": "{}\n" };
  kit.repo.commit({ ...KIT, ...rules, ...Object.fromEntries(told.map((file) => [file, "text\n"])), "docs/notes.md": "Notes.\n", "src/a.ts": "a();\n" });
  stamp(kit.repo);
  const github = fakeGitHub(GITHUB);
  await pr(kit.repo.dir, NARRATIVE, github.io);
  const flagged = /flagged: Changes to what every session in this repository is told or allowed: (.*)\.\n/.exec(github.output())?.[1] ?? "";
  assert.deepEqual(flagged.split(", ").map((file) => file.slice(1, -1)).toSorted(), [...told, ...Object.keys(KIT)].toSorted());
  assert.ok(github.output().includes("flagged: Changes to what CI runs or checks: `rulesets/typescript/oxlintrc.jsonc`.\n"), "the kit's rule sets");
});

const OPEN_PR = { number: 12, url: "https://github.com/org/kit/pull/12", title: "Add a thing" };
const REVIEWS = 'api --paginate repos/org/kit/pulls/12/reviews --jq .[] | select(.state != "COMMENTED") | "\\(.user.login) \\(.state) \\(.commit_id)"';

/** The arguments of the `gh pr edit` call. */
function editOf(github: FakeGitHub): string {
  return github.calls.find((call) => call.args[0] === "pr" && call.args[1] === "edit")?.args.join(" ") ?? "";
}

test("updates the open PR of the branch instead of opening another; an issue elsewhere is linked, not closed", async (t) => {
  const { repo } = setup(t, { ...ITEM, repo: "org/home", url: "https://github.com/org/home/issues/7" });
  stamp(repo, {}, true);
  const head = repo.git("rev-parse", "HEAD").trim();
  const github = fakeGitHub({ ...GITHUB, openPrs: [OPEN_PR], reviews: [{ login: "owner-a", state: "APPROVED", commit: head }] });
  await pr(repo.dir, NARRATIVE, github.io);
  // The unchanged title stays out of the edit: sent with the body, it keeps GitHub from starting the `names` run.
  // The person's approval of the commit pushed stands, so the edit requests no review.
  assert.deepEqual(
    github.calls.map((call) => call.args.join(" ")),
    [
      "repo view org/kit --json visibility",
      `pr list --repo org/kit --head ${BRANCH} --state open --json number,url,title`,
      "api user --jq .login",
      ADMINS,
      REVIEWS,
      "pr edit 12 --repo org/kit --body-file -",
    ],
  );
  const body = bodyOf(github);
  assert.match(body, /^Work item: \[org\/home#7\]\(https:\/\/github\.com\/org\/home\/issues\/7\)\n\n## What changed/);
  assert.doesNotMatch(body, /Closes/);
  assert.equal(github.output(), "honsha pr: updated https://github.com/org/kit/pull/12\n");
});

test("an update sends the title only when the PR's title differs from the work item's", async (t) => {
  const { repo } = setup(t);
  stamp(repo);
  const github = fakeGitHub({ ...GITHUB, openPrs: [{ ...OPEN_PR, title: "An older title" }] });
  assert.equal(await pr(repo.dir, NARRATIVE, github.io), EXIT.ok);
  assert.equal(editOf(github), "pr edit 12 --title Add a thing --repo org/kit --body-file - --add-reviewer owner-a");
});

test("an update requests the person's review again unless their latest review, comments aside, approved the commit it pushes", async (t) => {
  const { repo } = setup(t);
  const approved = repo.git("rev-parse", "HEAD").trim();
  repo.commit({ "src/a.ts": "export const a = 2;\n" });
  stamp(repo);
  const head = repo.git("rev-parse", "HEAD").trim();
  const edit = async (reviews: NonNullable<FakeState["reviews"]>, admins = ["owner-a", "owner-b"]): Promise<string> => {
    const github = fakeGitHub({ agent: "agent-bot", admins, openPrs: [OPEN_PR], reviews });
    assert.equal(await pr(repo.dir, NARRATIVE, github.io), EXIT.ok);
    return editOf(github);
  };
  const requests = "pr edit 12 --repo org/kit --body-file - --add-reviewer owner-a,owner-b";
  const none = "pr edit 12 --repo org/kit --body-file -";

  // A push dismissed the approval: GitHub ended the request when the review was submitted, so none is left.
  assert.equal(await edit([{ login: "owner-a", state: "DISMISSED", commit: approved }]), requests);
  // An approval of an older commit: GitHub may dismiss it after the push, or keep it; the review is requested either way.
  assert.equal(await edit([{ login: "owner-a", state: "APPROVED", commit: approved }]), requests);
  assert.equal(await edit([{ login: "owner-b", state: "APPROVED", commit: head }]), none, "any of the person's accounts");
  assert.equal(await edit([{ login: "owner-a", state: "APPROVED", commit: head }, { login: "owner-a", state: "COMMENTED", commit: head }]), none);
  assert.equal(await edit([{ login: "owner-a", state: "APPROVED", commit: head }, { login: "owner-b", state: "CHANGES_REQUESTED", commit: head }]), requests);
  assert.equal(await edit([{ login: "owner-a", state: "APPROVED", commit: null }]), requests);
  assert.equal(await edit([{ login: "agent-bot", state: "APPROVED", commit: head }]), requests, "the agent's review is not the person's");
  assert.equal(await edit([]), requests);
  // Without an admin no one could approve the update either: it refuses before pushing.
  await assert.rejects(edit([], ["agent-bot"]), (error) => error instanceof CliError && error.message.startsWith("no account other than the one gh is signed in as has admin rights"));
});

test("what the remote says when it refuses the push is shown without invisible characters", async (t) => {
  const { repo, bare } = setup(t);
  stamp(repo);
  // Git shows a remote's control characters as ^X itself, but passes invisible ones: here a right-to-left override.
  writeFileSync(path.join(bare, "hooks", "pre-receive"), "#!/bin/sh\nprintf 'refused \\342\\200\\256here\\n' >&2\nexit 1\n", { mode: 0o755 });
  await assert.rejects(pr(repo.dir, NARRATIVE, fakeGitHub(GITHUB).io), (error) => {
    assert.ok(error instanceof Error);
    assert.match(error.message, /^git push failed:\n[\s\S]*remote: refused here *\(control or invisible characters removed: 1\)\n/);
    assert.doesNotMatch(error.message, /‮/);
    return true;
  });
});

test("never merges, never turns on auto-merge, never force-pushes", async (t) => {
  const { repo, bare } = setup(t);
  stamp(repo);
  const github = fakeGitHub(GITHUB);
  await pr(repo.dir, NARRATIVE, github.io);
  for (const call of github.calls) assert.doesNotMatch(call.args.join(" "), /merge|--auto/);

  // Someone else's commit on the remote branch: the push is refused, and pr does not force it.
  const other = makeTempDir(t);
  runOk("git", ["clone", "--quiet", "--branch", BRANCH, bare, other]);
  runOk("git", ["-c", "user.name=Other", "-c", "user.email=other@example.org", "commit", "--quiet", "--allow-empty", "-m", "other"], { cwd: other });
  runOk("git", ["push", "--quiet", "origin", BRANCH], { cwd: other });
  const theirs = remoteHead(bare);
  repo.commit({ "src/a.ts": "export const a = 2;\n" });
  stamp(repo);
  const again = fakeGitHub(GITHUB);
  await assert.rejects(pr(repo.dir, NARRATIVE, again.io), /git push failed[\s\S]*Never force-push/);
  assert.equal(remoteHead(bare), theirs);
  assert.deepEqual(
    again.calls.map((call) => call.args.slice(0, 2).join(" ")),
    ["repo view", "pr list", "api user", "api --paginate"],
    "only reads before the push, and no PR opened or updated after a refused one",
  );
});

test("a PR it opens requests the review of every admin but the agent; without one, or with an odd login, it refuses before pushing", async (t) => {
  const { repo, bare } = setup(t);
  stamp(repo);
  const github = fakeGitHub({ agent: "agent-bot", admins: ["owner-a", "Agent-Bot", "owner-b"] });
  await pr(repo.dir, NARRATIVE, github.io);
  assert.equal(remoteHead(bare), repo.git("rev-parse", "HEAD").trim());
  const create = github.calls.find((call) => call.args[1] === "create")?.args ?? [];
  assert.deepEqual(create.slice(-2), ["--reviewer", "owner-a,owner-b"]);

  const refuses = async (admins: string[], pattern: RegExp): Promise<void> => {
    const { repo: other, bare: otherBare } = setup(t);
    stamp(other);
    const lone = fakeGitHub({ agent: "agent-bot", admins });
    await assert.rejects(pr(other.dir, NARRATIVE, lone.io), (error) => error instanceof CliError && pattern.test(error.message));
    assert.equal(remoteHead(otherBare), undefined);
    assert.ok(lone.calls.every((call) => call.args[0] !== "pr" || call.args[1] === "list"));
  };
  await refuses(["agent-bot"], /^no account other than the one gh is signed in as has admin rights on org\/kit, so no one could approve a PR/);
  await refuses([], /^no account other than the one gh is signed in as has admin rights on org\/kit/);
  await refuses(["owner-a", "evil,agent-bot"], /^gh api: org\/kit's admins include a login GitHub would not issue: evil,agent-bot$/);
});

test("on a public repository, a personal name or a missing list stops the PR before anything is pushed", async (t) => {
  const { repo, bare } = setup(t);
  repo.commit({ "docs/notes.md": "Made for Acme.\n" }, "Add notes\n\nAsked by Widgetco.");
  stamp(repo);
  const state: FakeState = { ...GITHUB, visibility: "PUBLIC", repos: ["org/kit", "acme/shop"] };
  const names = makeTempDir(t);
  await assert.rejects(pr(repo.dir, NARRATIVE, fakeGitHub(state).io, names), /no names list on this host: the person creates .*names\.txt/);

  writeFileSync(path.join(names, "names.txt"), "Widgetco\n");
  const github = fakeGitHub(state);
  await assert.rejects(pr(repo.dir, NARRATIVE, github.io, names), (error) => {
    assert.ok(error instanceof CliError);
    assert.match(error.message, /^org\/kit is public, and 2 places hold a personal name \(not printed here\):\n {2}commit [0-9a-f]{12} message line 3\n {2}commit [0-9a-f]{12} docs\/notes\.md line 1\n/);
    assert.doesNotMatch(error.message, /acme|widgetco/i);
    return true;
  });
  assert.equal(remoteHead(bare), undefined);
  assert.deepEqual(github.calls.map((call) => call.args.slice(0, 2).join(" ")), ["repo view", "api --paginate", "api user"]);
});

test("on a public repository, a personal name in the branch name, the PR title or the PR body stops the PR", async (t) => {
  const branch = "item/7-for-widgetco";
  const { repo, bare } = setup(t, { ...ITEM, title: "Add a thing for Widgetco", branch });
  repo.git("branch", "--move", branch);
  stamp(repo);
  const names = makeTempDir(t);
  writeFileSync(path.join(names, "names.txt"), "Widgetco\n");
  const github = fakeGitHub({ ...GITHUB, visibility: "PUBLIC", repos: ["org/kit"] });
  const body = NARRATIVE.replace("Load takes a strict flag.", "Load takes a strict flag.\n\nAsked by Widgetco.");
  await assert.rejects(pr(repo.dir, body, github.io, names), (error) => {
    assert.ok(error instanceof CliError);
    assert.match(error.message, /^org\/kit is public, and 3 places hold a personal name \(not printed here\):\n {2}branch item\/7-for-\*{8}\n {2}PR title\n {2}PR body line \d+\n/);
    assert.doesNotMatch(error.message, /widgetco/i);
    return true;
  });
  assert.equal(remoteHead(bare), undefined);
});

test("on a public repository, a change without listed names is pushed; its own owner and name and dropped words do not count", async (t) => {
  const { repo, bare } = setup(t);
  repo.commit({ "docs/kit.md": "The org's kit, sold in no shop.\n" });
  stamp(repo);
  const names = makeTempDir(t);
  writeFileSync(path.join(names, "names.txt"), "# The person and clients.\nWidgetco\n!shop\n");
  const github = fakeGitHub({ ...GITHUB, visibility: "PUBLIC", repos: ["org/kit", "acme/shop"] });
  assert.equal(await pr(repo.dir, NARRATIVE, github.io, names), EXIT.ok);
  assert.equal(remoteHead(bare), repo.git("rev-parse", "HEAD").trim());
});

test("refuses, before pushing anything, without current verify and review stamps or from the wrong place", async (t) => {
  const { repo, bare } = setup(t);
  const github = fakeGitHub(GITHUB);
  const refuses = async (pattern: RegExp, body = NARRATIVE): Promise<void> => {
    await assert.rejects(pr(repo.dir, body, github.io), (error) => error instanceof CliError && error.code === EXIT.failed && pattern.test(error.message));
  };

  await refuses(/no passing honsha verify/);
  stamp(repo, {}, false);
  await refuses(/no passing honsha review/);
  stamp(repo);
  repo.commit({ "src/a.ts": "export const a = 2;\n" });
  await refuses(/no passing honsha verify/);
  stamp(repo);
  writeStamp(repo.dir, { kind: "verify", key: stampKey(repo.dir), at: "2026-12-02T11:00:00Z", ok: true, detail: { steps: [{ name: "types", ok: "yes" }] } });
  await refuses(/the verify stamp lists no steps/);
  stamp(repo);

  repo.write({ "pr-body.md": NARRATIVE });
  await refuses(/uncommitted changes \(a PR body file belongs outside it\):\n\?\? pr-body\.md/);
  runOk("git", ["clean", "--quiet", "--force"], { cwd: repo.dir });

  await refuses(/the PR body file needs fixing/, "## What changed\n\nSomething.\n");
  repo.git("switch", "--quiet", "--create", "other");
  await refuses(/the work item is on item\/7-add-a-thing, but other is checked out/);
  repo.git("switch", "--quiet", "main");
  await refuses(/a PR comes from the work item's branch item\/7-add-a-thing, not from main/);

  assert.equal(remoteHead(bare), undefined);
  assert.deepEqual(github.calls, []);
  await assert.rejects(pr(makeRepo(t).dir, NARRATIVE, github.io), /no open work item here/);
  await assert.rejects(run([]), (error) => error instanceof CliError && error.code === EXIT.usage);
});

test("--body-file refuses a missing or unreadable file by name", async (t) => {
  const dir = makeTempDir(t);
  // A missing file, and a folder, which cannot be read as a file.
  for (const file of [path.join(dir, "missing.md"), dir]) {
    const named = (error: unknown): boolean =>
      error instanceof CliError && error.code === EXIT.failed && error.message.startsWith(`cannot read ${file}: `);
    await assert.rejects(run(["--body-file", file]), named);
  }
  // The name is quoted as one line, without its ANSI escape, which it counts.
  const escaped = (error: unknown): boolean =>
    error instanceof CliError &&
    error.message.startsWith(`cannot read ${path.join(dir, "missing.md")} (control or invisible characters removed: 5): `) &&
    !error.message.includes("\u001b");
  await assert.rejects(run(["--body-file", path.join(dir, "missing\u001b[31m.md")]), escaped);
});

test("the PR goes to origin's GitHub repository, read from its URL without showing it", (t) => {
  const repo = makeRepo(t);
  repo.git("remote", "add", "origin", "https://github.com/org/kit.git");
  const repoOf = (url: string): string => {
    repo.git("remote", "set-url", "origin", url);
    return originRepo(repo.dir);
  };
  assert.equal(repoOf("https://github.com/org/kit.git"), "org/kit");
  assert.equal(repoOf("https://github.com/org/kit"), "org/kit");
  assert.equal(repoOf("git@github.com:org/my.kit.git"), "org/my.kit");
  assert.equal(repoOf("ssh://git@github.com/org/kit.git"), "org/kit");
  assert.equal(repoOf("https://github.com/org/.github.git"), "org/.github");
  for (const url of ["https://github.com/org/..", "https://github.com/org/..git"])
    assert.throws(() => repoOf(url), CliError);
  assert.equal(repoOf("https://x-access-token:secret-value@github.com/org/kit.git"), "org/kit");
  assert.throws(() => repoOf("https://secret-value@example.org/org/kit.git"), (error) => {
    assert.ok(error instanceof CliError);
    assert.doesNotMatch(error.message, /secret-value/);
    return true;
  });
});

test("the body file: exactly the five narrative sections, follow-ups one per line", () => {
  const fails = (text: string, pattern: RegExp): void => {
    assert.throws(() => readNarrative(text), (error) => error instanceof CliError && pattern.test(error.message));
  };
  fails(`# PR\n\n${NARRATIVE}`, /text before the first heading/);
  fails(`${NARRATIVE}\n\n## How it was verified\n\nby hand`, /"## How it was verified" is written by honsha pr/);
  fails(`${NARRATIVE}\n\n## Open points for the person\n\n- one`, /"## Open points for the person" is written by honsha pr/);
  fails(`${NARRATIVE}\n\n## Notes\n\nmore`, /unknown section "## Notes"/);
  fails(`${NARRATIVE}\n\n## Why\n\nagain`, /"## Why" appears twice/);
  fails(NARRATIVE.replace("Low: one caller.", ""), /"## Risks" is empty/);
  fails(NARRATIVE.replace("## Why\n\nCallers asked for it.\n\n", ""), /missing "## Why"/);
  fails(NARRATIVE.replace("## Documentation\n\nNone needed: the flag is internal.\n\n", ""), /missing "## Documentation"/);
  fails(NARRATIVE.replace("- [ ] Document", "* Document"), /one "- \[ \] <text>" line per follow-up, not: \* Document/);
  fails(NARRATIVE.replace("- [ ] Document", "- [x] Document"), /not: - \[x\] Document/);

  const fenced = NARRATIVE.replace("Load takes a strict flag.", "Load takes a strict flag:\n\n```md\n## Not a section\n```\n\n### Details\n\nmore");
  assert.match(readNarrative(fenced).whatChanged, /## Not a section[\s\S]*### Details/);
  assert.deepEqual(readNarrative(NARRATIVE.replace("- [ ] Document the flag in the README.", "None.")).followUps, []);
  assert.deepEqual(readNarrative(NARRATIVE.replace(/\n\n/g, "\r\n\r\n")).followUps, ["Document the flag in the README."]);
});

test("the body ends with the session's follow-ups for sweep: one line each, without repeats, or None.", () => {
  const narrative = readNarrative(NARRATIVE);
  const followUps = [...narrative.followUps, "Tidy\nthe names.", "Document the flag in the README."];
  const parts = { item: ITEM, closes: true, flags: [], narrative: { ...narrative, followUps }, verified: ["ok"], checklists: "none", openPoints: [] };
  assert.ok(composeBody(parts).endsWith("## Follow-ups\n\n- [ ] Document the flag in the README.\n- [ ] Tidy the names.\n"));
  assert.ok(composeBody({ ...parts, narrative: { ...narrative, followUps: [] } }).endsWith("## Follow-ups\n\nNone.\n"));
});

test("text after the follow-up list and a blank line closes the body, after the list sweep reads", () => {
  const closing = "🤖 Generated with [Claude Code](https://claude.com/claude-code)";
  const narrative = readNarrative(`${NARRATIVE}\n\n- [ ] Tidy the names.\n\n${closing}\nsecond line`);
  assert.deepEqual([narrative.followUps, narrative.closing], [["Document the flag in the README.", "Tidy the names."], `${closing}\nsecond line`]);
  const parts = { item: ITEM, closes: true, flags: [], narrative, verified: ["ok"], checklists: "none", openPoints: [] };
  assert.ok(composeBody(parts).endsWith(`- [ ] Tidy the names.\n\n${closing}\nsecond line\n`));
  const none = readNarrative(NARRATIVE.replace("- [ ] Document the flag in the README.", `None.\n\n${closing}`));
  assert.deepEqual([none.followUps, none.closing], [[], closing]);
  assert.equal(readNarrative(NARRATIVE).closing, "");
  // Without a blank line, or before any follow-up line, the text is no follow-up.
  assert.throws(() => readNarrative(`${NARRATIVE}\n${closing}`), /not: 🤖 Generated/);
  // The closing text holds no item sweep would read, and no section of its own.
  for (const item of ["- [ ] Make an issue of this.", "  * [x] Or of this."])
    assert.throws(() => readNarrative(`${NARRATIVE}\n\n${closing}\n${item}`), /holds a task-list line, which sweep would read/);
  assert.throws(() => readNarrative(`${NARRATIVE}\n\n${closing}\n\n## Open points for the person\n\nNone.`), /written by honsha pr/);
  assert.throws(() => readNarrative(NARRATIVE.replace("- [ ] Document", "* Document")), /not: \* Document/);
});
