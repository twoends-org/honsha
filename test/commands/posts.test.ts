import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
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

function setup(t: TestContext, publicRepos = ["acme/kit"]) {
  const names = makeTempDir(t);
  writeFileSync(path.join(names, "names.txt"), "Pat Doe\n");
  const repo = makeRepo(t);
  repo.git("remote", "add", "origin", "https://github.com/acme/kit.git");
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
  assert.ok(refused?.startsWith("acme/kit is public, and 1 places of this post hold a personal name (not printed here):\n  file body.md line 2\n"), String(refused));
  assert.doesNotMatch(refused ?? "", /pat|doe|widgetco/i);

  const inline = reason(await s.check('gh pr comment 5 --repo acme/kit --body "Thanks, Pat Doe"'));
  assert.match(inline ?? "", /^acme\/kit is public, and 1 places of this post hold a personal name \(not printed here\):\n {2}command line\n/);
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
  const mutation = "gh api graphql -f query='mutation { addComment(input: {subjectId: \"I_1\", body: \"Pat Doe\"}) { clientMutationId } }'";
  assert.match(reason(await s.check(mutation)) ?? "", /^acme\/kit may be public, and 1 places/);
});

test("commands that post nothing pass without a call to GitHub", async (t) => {
  const s = setup(t);
  for (const command of ["git commit -m 'Pat Doe'", "gh issue view 5", "gh pr list", "gh api repos/acme/kit/issues/5", "echo gh issue"]) {
    assert.equal(await s.check(command), undefined, command);
  }
  assert.deepEqual(s.calls, []);
});

test("a text the hook cannot see is refused: a command substitution, or standard input without a heredoc", async (t) => {
  const s = setup(t);
  for (const command of ['gh issue comment 5 --body "$(cat body.md)"', "gh issue create -t x -F <(cat body.md)"]) {
    assert.match(reason(await s.check(command)) ?? "", /cannot see a text from a command substitution/, command);
  }
  assert.match(reason(await s.check("cat body.md | gh issue comment 5 --body-file -")) ?? "", /cannot see a text from standard input without a heredoc/);
  // Quoted, the heredoc expands nothing: `$(` in it is text, which the scan reads.
  assert.equal(await s.check("gh issue comment 5 --body-file - <<'EOF'\nRun $(date) here.\nEOF"), undefined);
  assert.match(reason(await s.check("gh issue comment 5 --body-file - <<EOF\nRun $(date) here.\nEOF")) ?? "", /command substitution/);
});

test("a body file that cannot be read fails the check, which the hook then refuses", async (t) => {
  const s = setup(t);
  await assert.rejects(s.check("gh issue create --title x --body-file missing.md"), /ENOENT/);
});
