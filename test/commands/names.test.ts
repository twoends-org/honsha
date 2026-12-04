import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { names } from "../../src/commands/names.ts";
import { CliError, EXIT } from "../../src/lib/errors.ts";
import { makeRepo, makeTempDir } from "../helpers/repo.ts";
import { fakeGitHub } from "./start-pr/fake-github.ts";

const NO_GH = fakeGitHub({ agent: "agent-bot", admins: [] });

test("in CI: the list from HONSHA_NAMES, the PR and its base from the event, the repository's own name left out", async (t) => {
  const repo = makeRepo(t);
  repo.commit({ "docs/a.md": "a\n" }, "Before the change, for Acme");
  const base = repo.git("rev-parse", "HEAD").trim();
  repo.commit({ "docs/kit.md": "About the kit.\n" }, "The change");
  // A detached HEAD and no origin, as actions/checkout leaves a pull request: only the event knows the base.
  repo.git("checkout", "--quiet", "--detach");
  const event = path.join(makeTempDir(t), "event.json");
  writeFileSync(event, JSON.stringify({ pull_request: { title: "Tidy up", body: "Thanks, Acme.", head: { ref: "acme-tidy" }, base: { sha: base } } }));
  const env = { CI: "true", HONSHA_NAMES: "acme\nkit\n", GITHUB_EVENT_PATH: event, GITHUB_REPOSITORY: "org/kit" };

  const github = fakeGitHub({ agent: "agent-bot", admins: [] });
  assert.equal(await names(repo.dir, env, github.io, makeTempDir(t)), EXIT.failed);
  assert.equal(github.output(), "honsha names: 2 places hold a personal name (not printed here):\n  branch ****-tidy\n  PR body\n");
  assert.deepEqual(github.calls, [], "CI asks GitHub nothing");

  await assert.rejects(names(repo.dir, { ...env, HONSHA_NAMES: "" }, NO_GH.io, makeTempDir(t)), /CI fails closed/);
  await assert.rejects(names(repo.dir, { ...env, GITHUB_EVENT_PATH: "" }, NO_GH.io, makeTempDir(t)), CliError);
});

test("on a host: the host's list, the change since the merge base, the branch; a clean change passes", async (t) => {
  const repo = makeRepo(t);
  repo.git("remote", "add", "origin", "https://github.com/org/kit.git");
  repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  repo.git("switch", "--quiet", "--create", "item/3-tidy");
  repo.commit({ "docs/kit.md": "About the kit.\n" }, "Tidy the kit's docs");
  const dir = makeTempDir(t);
  writeFileSync(path.join(dir, "names.txt"), "Widgetco\n");

  const github = fakeGitHub({ agent: "agent-bot", admins: [], repos: ["org/kit", "acme/portal"] });
  assert.equal(await names(repo.dir, {}, github.io, dir), EXIT.ok);
  assert.equal(github.output(), "honsha names: no listed name in 1 commits, the branch name\n");

  repo.commit({ "docs/portal.md": "x\n" });
  const again = fakeGitHub({ agent: "agent-bot", admins: [], repos: ["org/kit", "acme/portal"] });
  assert.equal(await names(repo.dir, {}, again.io, dir), EXIT.failed);
  assert.match(again.output(), /1 places hold a personal name \(not printed here\):\n {2}commit [0-9a-f]{12} path docs\/\*{6}\.md\n/);
});

test("on a host: the agent's commits pass while it owns a repository, since its login is not a name", async (t) => {
  const repo = makeRepo(t);
  repo.git("remote", "add", "origin", "https://github.com/org/kit.git");
  repo.git("update-ref", "refs/remotes/origin/main", "HEAD");
  repo.git("switch", "--quiet", "--create", "item/4-tidy");
  repo.git("config", "user.name", "agent-bot");
  repo.git("config", "user.email", "agent-bot@users.noreply.example.org");
  repo.commit({ "docs/kit.md": "About the kit.\n" }, "Tidy the kit's docs");
  const dir = makeTempDir(t);
  writeFileSync(path.join(dir, "names.txt"), "Widgetco\n");

  const github = fakeGitHub({ agent: "agent-bot", admins: [], repos: ["org/kit", "agent-bot/kit-fork"] });
  assert.equal(await names(repo.dir, {}, github.io, dir), EXIT.ok, github.output());
});
