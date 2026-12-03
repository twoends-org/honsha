import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { checkKit } from "../../../src/commands/verify/kit.ts";
import type { Io } from "../../../src/commands/verify/step.ts";
import { makeRepo, makeTempDir } from "../../helpers/repo.ts";
import { fakeIo, KIT_URL, makeKitFiles, result, testContext, type FakeIo } from "./fixtures.ts";

const PLUGIN_SHA = "0123456789ab";
const MAIN = `${PLUGIN_SHA}${"c".repeat(28)}`;

function lsRemote(sha: string, code = 0): Pick<Io, "run"> {
  return { run: () => Promise.resolve(code === 0 ? result(0, `${sha}\trefs/heads/main\n`) : result(code, "", "fatal: unable to access")) };
}

function kitClone(t: TestContext, withOrigin = true): { dir: string; head: string; first: string } {
  const repo = makeRepo(t, { "README.md": "kit\n" });
  makeKitFiles(repo.dir);
  repo.commit({}, "kit files");
  if (withOrigin) repo.git("remote", "add", "origin", KIT_URL);
  const first = repo.git("rev-parse", "HEAD~1").trim();
  return { dir: repo.dir, head: repo.git("rev-parse", "HEAD").trim(), first };
}

/** The plugin installed at user scope from a marketplace, recorded in `claudeDir` as Claude Code does. */
function installPlugin(claudeDir: string, options: { version?: string; source?: Record<string, string> } = {}): string {
  const version = options.version ?? PLUGIN_SHA;
  const plugins = path.join(claudeDir, "plugins");
  const dir = path.join(plugins, "cache", "acme-market", "honsha", version);
  mkdirSync(dir, { recursive: true });
  makeKitFiles(dir);
  const at = "2026-12-01T00:00:00Z";
  const install = { scope: "user", installPath: dir, version, installedAt: at, lastUpdated: at, gitCommitSha: MAIN };
  writeFileSync(path.join(plugins, "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "honsha@acme-market": [install] } }));
  const marketplace = { source: options.source ?? { source: "git", url: KIT_URL }, installLocation: path.join(plugins, "marketplaces", "acme-market"), lastUpdated: at };
  writeFileSync(path.join(plugins, "known_marketplaces.json"), JSON.stringify({ "acme-market": marketplace }));
  return dir;
}

function pluginContext(t: TestContext, claudeDir: string, kitRoot: string, io: FakeIo = fakeIo()) {
  return testContext(t, makeTempDir(t), "HEAD", { kitRoot, claudeDir, io });
}

test("in CI the kit is not compared: the workflow checks it out at its own commit", async (t) => {
  const outcome = await checkKit(testContext(t, makeTempDir(t), "HEAD", { ci: true }));
  assert.equal(outcome.status, "skipped");
});

test("a clone that contains main, or is ahead of it, is up to date", async (t) => {
  const kit = kitClone(t);
  for (const main of [kit.head, kit.first]) {
    const io = fakeIo(lsRemote(main));
    const outcome = await checkKit(testContext(t, makeTempDir(t), "HEAD", { kitRoot: kit.dir, io }));
    assert.equal(outcome.status, "ok", outcome.details.join("\n"));
    assert.deepEqual(io.calls[0]?.args, ["ls-remote", KIT_URL, "refs/heads/main"]);
  }
});

test("a clone without main's latest commit is refused, with how to update", async (t) => {
  const kit = kitClone(t);
  const outcome = await checkKit(testContext(t, makeTempDir(t), "HEAD", { kitRoot: kit.dir, io: fakeIo(lsRemote(MAIN)) }));
  assert.equal(outcome.status, "failed");
  assert.match(outcome.summary, /behind its main 0123456789ab/);
  assert.match(outcome.details[0] ?? "", /git pull/);
});

test("the installed plugin's version is its commit, compared with the main of its marketplace's repository", async (t) => {
  const claudeDir = makeTempDir(t);
  const dir = installPlugin(claudeDir);
  const io = fakeIo(lsRemote(MAIN));
  const current = await checkKit(pluginContext(t, claudeDir, dir, io));
  assert.equal(current.status, "ok", current.details.join("\n"));
  assert.deepEqual(io.calls[0]?.args, ["ls-remote", KIT_URL, "refs/heads/main"]);

  const behind = await checkKit(pluginContext(t, claudeDir, dir, fakeIo(lsRemote("f".repeat(40)))));
  assert.equal(behind.status, "failed");
  assert.equal(behind.details[0], "run `claude plugin update honsha@acme-market`, then /reload-plugins in the session or start a new one");

  const github = makeTempDir(t);
  const fromGitHub = fakeIo(lsRemote(MAIN));
  await checkKit(pluginContext(t, github, installPlugin(github, { source: { source: "github", repo: "acme/honsha" } }), fromGitHub));
  assert.deepEqual(fromGitHub.calls[0]?.args, ["ls-remote", "https://github.com/acme/honsha.git", "refs/heads/main"]);
});

test("an unknown install, an unknown repository or an unreachable main fails", async (t) => {
  const unknown = await checkKit(testContext(t, makeTempDir(t), "HEAD", { kitRoot: makeTempDir(t) }));
  assert.match(unknown.summary, /cannot tell which commit/);

  const installed = makeTempDir(t);
  installPlugin(installed);
  const elsewhere = await checkKit(pluginContext(t, installed, makeTempDir(t)));
  assert.match(elsewhere.summary, /cannot tell which commit/, "a folder that is not the installed plugin's");

  const noOrigin = await checkKit(testContext(t, makeTempDir(t), "HEAD", { kitRoot: kitClone(t, false).dir }));
  assert.match(noOrigin.summary, /repository is unknown/);
  assert.match(noOrigin.details[0] ?? "", /has no origin remote/);

  const npm = makeTempDir(t);
  const noRepository = await checkKit(pluginContext(t, npm, installPlugin(npm, { source: { source: "npm", package: "honsha" } })));
  assert.match(noRepository.summary, /repository is unknown/);

  const tagged = makeTempDir(t);
  const release = await checkKit(pluginContext(t, tagged, installPlugin(tagged, { version: "1.0.0" })));
  assert.match(release.summary, /has the version "1\.0\.0", not a commit/);

  const token = makeTempDir(t);
  const source = { source: "git", url: "https://someone:not-a-real-token@example.org/acme/honsha.git" };
  const offline = await checkKit(pluginContext(t, token, installPlugin(token, { source }), fakeIo(lsRemote("", 128))));
  assert.equal(offline.status, "failed");
  assert.equal(offline.summary, "cannot read the main of https://example.org/acme/honsha.git");
  assert.deepEqual(offline.details, ["fatal: unable to access"]);
});
