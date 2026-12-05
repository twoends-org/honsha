import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { checkPost } from "../../src/commands/rules/posts.ts";
import type { RunResult } from "../../src/lib/exec.ts";
import type { GhRunner } from "../../src/lib/gh.ts";
import { isRecord } from "../../src/lib/json.ts";
import { makeRepo, makeTempDir } from "../helpers/repo.ts";

const ok = (stdout: string): RunResult => ({ code: 0, stdout, stderr: "", timedOut: false });

/** gh as GitHub would answer: the agent, the repositories it reaches, and which of them are public. */
function fakeGh(publicRepos: string[]): { gh: GhRunner; calls: string[] } {
  const calls: string[] = [];
  const gh: GhRunner = (args) => {
    const call = args.join(" ");
    calls.push(call);
    if (call === "api user --jq .login") return Promise.resolve(ok("acme-agent\n"));
    if (call.startsWith("api --paginate user/repos")) return Promise.resolve(ok("acme/app\nacme/kit\nwidgetco/shop\n"));
    const repo = /^repo view (\S+) --json visibility$/.exec(call)?.[1];
    if (repo !== undefined)
      return Promise.resolve(ok(JSON.stringify({ visibility: publicRepos.includes(repo) ? "PUBLIC" : "PRIVATE" })));
    return Promise.resolve({ code: 1, stdout: "", stderr: `unexpected: ${call}`, timedOut: false });
  };
  return { gh, calls };
}

function setup(t: TestContext, publicRepos = ["acme/kit"], origin = "acme/kit") {
  const names = makeTempDir(t);
  writeFileSync(path.join(names, "names.txt"), "Pat Doe\n");
  const repo = makeRepo(t);
  repo.git("remote", "add", "origin", `https://github.com/${origin}.git`);
  const { gh, calls } = fakeGh(publicRepos);
  const check = (command: string) => checkPost(command, { cwd: repo.dir, root: repo.dir }, { gh, namesDir: names });
  return { dir: repo.dir, calls, check };
}

/** The refusal's reason, or undefined when the post passes. */
function reason(output: object | undefined): string | undefined {
  if (output === undefined) return undefined;
  const decision = isRecord(output) ? output["hookSpecificOutput"] : undefined;
  assert.ok(isRecord(decision) && decision["permissionDecision"] === "deny");
  return String(decision["permissionDecisionReason"]);
}

test("a post to a public repository that names someone is refused, with the places and not the names", async (t) => {
  const s = setup(t);
  writeFileSync(path.join(s.dir, "body.md"), "Fine line.\nAsk pat doe, or Widgetco.\n");
  const refused = reason(await s.check("gh issue create --title 'A widget' --body-file body.md"));
  assert.ok(
    refused?.startsWith(
      "acme/kit is public, and 1 places of it hold a personal name (not printed here):\n  file body.md line 2\n",
    ),
    String(refused),
  );
  assert.doesNotMatch(refused ?? "", /pat|doe|widgetco/i);

  const inline = reason(await s.check('gh pr comment 5 --repo acme/kit --body "Thanks, Pat Doe"'));
  assert.match(
    inline ?? "",
    /^acme\/kit is public, and 1 places of it hold a personal name \(not printed here\):\n {2}command line\n/,
  );
  const heredoc = "gh issue comment 5 --body-file - <<'EOF'\nA line.\nShop talk with $(Widgetco)\nEOF";
  assert.match(reason(await s.check(heredoc)) ?? "", /command line line 3/);
  const field = reason(await s.check("gh api repos/acme/kit/issues -f title=t -F body=@body.md"));
  assert.match(field ?? "", /file body\.md line 2/);
});

test("a post without a listed name passes, and the scanned repository's own owner and name are no hit", async (t) => {
  const s = setup(t);
  writeFileSync(path.join(s.dir, "body.md"), "The kit of acme: acme/kit.\n");
  assert.equal(await s.check("gh issue create --title 'kit' --body-file body.md"), undefined);
  assert.equal(await s.check("gh issue comment 5 -R acme/kit -b 'acme/kit, again'"), undefined);
});

test("a post to a private repository is not scanned; a GraphQL mutation, which names none, is", async (t) => {
  const s = setup(t, []);
  assert.equal(await s.check("gh issue comment 5 --body 'Thanks, Pat Doe'"), undefined);
  assert.ok(!s.calls.some((call) => call.includes("user/repos")), "no list is fetched");
  const mutation =
    'gh api graphql -f query=\'mutation { addComment(input: {subjectId: "I_1", body: "Pat Doe"}) { clientMutationId } }\'';
  assert.match(reason(await s.check(mutation)) ?? "", /^This post may go to a public repository, and 1 places/);
  const elsewhere = "cd ../other && gh issue comment 5 --body 'Thanks, Pat Doe'";
  assert.match(reason(await s.check(elsewhere)) ?? "", /^This post may go to a public repository/);
  assert.match(
    reason(await s.check("gh api -H 'Accept: x' -f body='Pat Doe' some/endpoint")) ?? "",
    /^This post may go/,
  );
});

test("the target is the repository the command names in its own words: a URL, GH_REPO, a flag, the endpoint", async (t) => {
  // The project's origin is private; the post goes to the public kit.
  const s = setup(t, ["acme/kit"], "acme/app");
  for (const command of [
    "gh issue comment https://github.com/acme/kit/issues/5 --body 'Thanks, Pat Doe'",
    "GH_REPO=acme/kit gh issue comment 5 --body 'Thanks, Pat Doe'",
    "gh pr comment 5 --repo=github.com/acme/kit --body 'Thanks, Pat Doe'",
    "gh api repos/acme/kit/issues/5/comments -f body='Thanks, Pat Doe'",
  ]) {
    assert.match(reason(await s.check(command)) ?? "", /^acme\/kit is public, and 1 places/, command);
  }
  assert.ok(!s.calls.some((call) => call.includes("repo view acme/app")), "the origin is not asked");
  assert.match(
    reason(await s.check("export GH_REPO=acme/kit; gh issue comment 5 --body 'Pat Doe'")) ?? "",
    /^This post may go/,
  );
  // A repository named in the posted text is no target: its owner and name stay on the list.
  const quoted =
    "gh issue comment 5 -R acme/kit --body 'See repos/widgetco/shop and -R widgetco/shop, or https://github.com/widgetco/shop/issues/1'";
  assert.match(reason(await s.check(quoted)) ?? "", /^acme\/kit is public, and 1 places/);
});

test("a private repository's owner and name stay on the list, even when another command of the line goes to it", async (t) => {
  const s = setup(t);
  for (const command of [
    "gh issue view https://github.com/widgetco/shop/issues/1 && gh issue comment 5 --body 'A widgetco shop'",
    "gh api repos/widgetco/shop/issues/1; gh api repos/acme/kit/issues/5/comments -f body='A widgetco shop'",
    "gh issue comment 5 -R widgetco/shop --body ok && gh issue comment 6 -R acme/kit --body 'A widgetco shop'",
    "gh issue comment 5 -b GH_REPO=widgetco/shop -R acme/kit --body 'A widgetco shop'",
  ]) {
    assert.match(reason(await s.check(command)) ?? "", /^acme\/kit is public, and 1 places of it hold/, command);
  }
});

test("the spellings gh accepts are read as gh reads them, and a post another program runs is refused", async (t) => {
  // The project's origin is private; each post goes to the public kit, or the scan cannot tell where.
  const s = setup(t, ["acme/kit"], "acme/app");
  writeFileSync(path.join(s.dir, "body.md"), "Thanks, Pat Doe\n");
  for (const command of [
    "gh issue -R acme/kit comment 5 --body 'Thanks, Pat Doe'",
    "gh issue comment 5 -Racme/kit --body 'Thanks, Pat Doe'",
    "gh issue comment 5 -R=acme/kit --body 'Thanks, Pat Doe'",
    "gh issue create -Racme/kit -t x -Fbody.md",
    "gh api repos/acme/kit/issues/5/comments -fbody='Thanks, Pat Doe'",
    "if true; then gh issue comment 5 -R acme/kit --body 'Thanks, Pat Doe'; fi",
    "(gh issue comment 5 -R acme/kit --body 'Thanks, Pat Doe')",
    "gh.exe issue comment 5 -R acme/kit --body 'Thanks, Pat Doe'",
    "\"gh\" issue comment 5 -R acme/kit --body 'Thanks, Pat Doe'",
    "C:/tools/GH.EXE issue comment 5 -R acme/kit --body 'Thanks, Pat Doe'",
    "gh pr comment --edit-last https://github.com/acme/kit/pull/5 --body 'Thanks, Pat Doe'",
    "gh pr review -c HTTP://GitHub.com/acme/kit/pull/5 -b 'Thanks, Pat Doe'",
  ]) {
    assert.match(reason(await s.check(command)) ?? "", /^acme\/kit is public, and 1 places/, command);
  }
  // What the scan cannot place is scanned as public: a repository or URL it does not read, a folder the line moves to,
  // a post in another program's words.
  for (const command of [
    "gh issue comment 5 -R HOST/acme/kit --body 'Thanks, Pat Doe'",
    "gh issue comment https://example.org/acme/kit/issues/5 --body 'Thanks, Pat Doe'",
    "(cd ../kit && gh issue comment 5 --body 'Thanks, Pat Doe')",
    "GIT_DIR=../kit/.git gh issue comment 5 --body 'Thanks, Pat Doe'",
    "stdbuf -o0 gh issue comment 5 --body 'Thanks, Pat Doe'",
    "git commit -m 'gh issue comment 5 --body Pat Doe'",
  ]) {
    assert.match(reason(await s.check(command)) ?? "", /^This post may go to a public repository/, command);
  }
  const moved = reason(await s.check("cd docs && gh issue comment 5 -R acme/kit --body-file body.md"));
  assert.match(moved ?? "", /cannot see which file a post reads after the line changes folder/);
  for (const command of [
    "bash -c 'gh issue comment 5 -R acme/kit --body \"Thanks, $NAME\"'",
    "echo 5 | xargs gh issue comment -R acme/kit --body ok",
    "env GH_REPO=acme/kit gh issue comment 5 --body ok",
    "echo 'gh issue comment 5 -R acme/kit --body \"$B\"' | bash",
    "setsid sh -c 'gh issue comment 5 -R acme/kit --body ok'",
    "pnpm exec gh issue comment 5 --body ok",
    "bash <<'EOF'\ngh issue comment 5 -R acme/kit --body \"$B\"\nEOF",
  ]) {
    assert.match(reason(await s.check(command)) ?? "", /cannot see a post that another program runs/, command);
  }
  assert.match(
    reason(await s.check("gh issue comment 5 --body $'P\\x61t Doe'")) ?? "",
    /cannot see a text the shell expands/,
  );
});

test("commands that post nothing pass without a call to GitHub", async (t) => {
  const s = setup(t);
  for (const command of [
    "git commit -m 'Pat Doe'",
    "gh issue view 5",
    "gh pr list",
    "gh api repos/acme/kit/issues/5",
    "echo gh issue",
    "high issue comment",
  ]) {
    assert.equal(await s.check(command), undefined, command);
  }
  assert.deepEqual(s.calls, []);
});

test("a text the hook cannot see is refused: what the shell expands, or standard input without a heredoc", async (t) => {
  const s = setup(t);
  const expands = [
    'gh issue comment 5 --body "$(cat body.md)"',
    "gh issue create -t x -F <(cat body.md)",
    'read B < body.md; gh issue comment 5 --body "$B"',
    "gh issue comment 5 --body ${BODY}",
    'gh issue comment 5 --body "it`s here"',
    "gh issue comment 5 --body-file - <<EOF\nRun $(date) here.\nEOF",
    "gh issue comment 5 --body-file - <<EOF\nIt's $NAME here.\nEOF",
    "gh issue comment 5 --body-file - <<'EOF'\nquoted\nEOF\ngh issue comment 6 --body \"$(cat body.md)\"",
  ];
  for (const command of expands) {
    assert.match(reason(await s.check(command)) ?? "", /cannot see a text the shell expands/, command);
  }
  assert.match(
    reason(await s.check("cat body.md | gh issue comment 5 --body-file -")) ?? "",
    /cannot see standard input without a heredoc/,
  );
  // What the shell leaves as it is: single quotes, a quoted heredoc, an escaped dollar. The scan reads it.
  for (const command of [
    "gh issue comment 5 --body 'costs $5, `x`'",
    'gh issue comment 5 --body "costs \\$5"',
    "gh issue comment 5 --body-file - <<'EOF'\nRun $(date) here.\nEOF",
  ]) {
    assert.equal(await s.check(command), undefined, command);
  }
});

test("a body file must be a regular file of a body's size; one that cannot be read fails the check", async (t) => {
  const s = setup(t);
  writeFileSync(path.join(s.dir, "big.md"), "x".repeat(262_145));
  assert.match(
    reason(await s.check("gh issue create --title x --body-file big.md")) ?? "",
    /cannot see big\.md: a post reads a regular file of at most 262144 bytes/,
  );
  mkdirSync(path.join(s.dir, "folder"));
  assert.match(
    reason(await s.check("gh issue create --title x --body-file folder")) ?? "",
    /a post reads a regular file/,
  );
  await assert.rejects(s.check("gh issue create --title x --body-file missing.md"), /ENOENT/);
});
