import assert from "node:assert/strict";
import { cpSync, mkdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { checkKit } from "../../../src/commands/verify/kit.ts";
import type { Io } from "../../../src/commands/verify/step.ts";
import { EXIT } from "../../../src/lib/errors.ts";
import { run } from "../../../src/lib/exec.ts";
import { HANDED_OVER, installedCli } from "../../../src/lib/kit.ts";
import { KIT_ROOT, kitPath } from "../../../src/lib/paths.ts";
import { quoted } from "../../../src/lib/quoted.ts";
import { makeRepo, makeTempDir } from "../../helpers/repo.ts";
import { PROJECT } from "../delivery/kit.ts";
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

/** This kit copied into `dir` as one version of the plugin in Claude Code's cache. */
function copyKit(dir: string): void {
  for (const folder of ["src", "standards", "rulesets"]) cpSync(kitPath(folder), path.join(dir, folder), { recursive: true });
}

/** Runs the CLI of the copy in `kitDir`, as a session that loaded that copy runs `honsha`. */
/** A copy's CLI, with the host's folders inside `claudeDir`: a real `verify` prunes the cache and its former folder. */
function runCopy(kitDir: string, claudeDir: string, args: string[], options: { cwd?: string; input?: string } = {}) {
  const env = { ...process.env, CLAUDE_CONFIG_DIR: claudeDir, LOCALAPPDATA: path.join(claudeDir, "local"), XDG_CACHE_HOME: path.join(claudeDir, "cache") };
  return run(process.execPath, [path.join(kitDir, "src", "cli.ts"), ...args], { ...options, env, timeoutMs: 120_000 });
}

test("a session's older copy of the plugin hands each command to the installed one, with its input and exit code", async (t) => {
  const claudeDir = makeTempDir(t);
  const installed = installPlugin(claudeDir);
  const older = path.join(path.dirname(installed), "fedcba987654");
  copyKit(older);
  // An installed version without its CLI (removed, or half-written): the older copy runs itself, as before.
  assert.equal(installedCli(older, claudeDir), undefined);
  const itself = await runCopy(older, claudeDir, ["help"]);
  assert.equal(itself.code, EXIT.ok, itself.stderr);
  assert.match(itself.stdout, /^usage: honsha <command>/);

  // A CLI that says, as the installed one does, that its command started: its exit code stands, and nothing runs again.
  const started = `if (process.env.${HANDED_OVER} !== undefined) writeSync(3, "started\\n");\n`;
  const echo = `import { readFileSync, realpathSync, writeSync } from "node:fs";\n${started}process.stdout.write(JSON.stringify({ args: process.argv.slice(2), input: readFileSync(0, "utf8"), loaded: realpathSync.native(process.env.${HANDED_OVER}) }));\nprocess.exitCode = 3;\n`;
  mkdirSync(path.join(installed, "src"));
  writeFileSync(path.join(installed, "src", "cli.ts"), echo);

  const ran = await runCopy(older, claudeDir, ["rules", "--flag"], { input: "hook input" });
  assert.equal(ran.code, 3, ran.stderr);
  // The copy the session loaded names itself.
  assert.deepEqual(JSON.parse(ran.stdout), { args: ["rules", "--flag"], input: "hook input", loaded: realpathSync.native(older) });
  assert.equal(installedCli(older, claudeDir), path.join(installed, "src", "cli.ts"));
  assert.equal(installedCli(installed, claudeDir), undefined, "the installed copy runs itself");
  assert.equal(installedCli(KIT_ROOT, claudeDir), undefined, "so does a clone");
});

test("an installed copy that fails before its command starts leaves the command, hooks included, to the older copy", async (t) => {
  const claudeDir = makeTempDir(t);
  const installed = installPlugin(claudeDir);
  copyKit(installed);
  const older = path.join(path.dirname(installed), "fedcba987654");
  copyKit(older);
  // Half-written by an update: its CLI is there, a module that the CLI imports is not yet.
  rmSync(path.join(installed, "src", "lib", "json.ts"));

  const help = await runCopy(older, claudeDir, ["help"]);
  assert.equal(help.code, EXIT.ok, help.stderr);
  assert.equal(help.stdout.match(/^usage: honsha /gm)?.length, 1, "printed once, by the older copy");
  assert.match(help.stderr, /ERR_MODULE_NOT_FOUND/, "the installed copy's own failure stays visible");

  // The PreToolUse hook still checks the call: the older copy's `rules` gets the hook input and stops the first edit.
  const project = makeRepo(t, { "honsha.json": PROJECT });
  const input = { session_id: "s1", cwd: project.dir, hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: path.join(project.dir, "src", "a.ts") } };
  const hook = await runCopy(older, claudeDir, ["rules"], { cwd: project.dir, input: JSON.stringify(input) });
  assert.equal(hook.code, EXIT.ok, hook.stderr);
  assert.match(hook.stdout, /"permissionDecision":"deny".*--- stack typescript \(standards\/stacks\/typescript\.md\)/);
});

test("an unknown command is refused without loading every command for the help text", async (t) => {
  const kit = makeTempDir(t);
  copyKit(kit);
  writeFileSync(path.join(kit, "src", "commands", "names.ts"), 'throw new Error("loaded");\n');
  const unknown = await runCopy(kit, makeTempDir(t), ["no-such-command"]);
  assert.equal(unknown.code, EXIT.usage, unknown.stderr);
  assert.equal(unknown.stderr, 'honsha: unknown command "no-such-command". Run "honsha help".\n');
});

test("verify in a session that loaded an older copy passes the kit check at main, and refuses behind it", async (t) => {
  // The kit's repository as the marketplace names it, with the installed version at its main.
  const kitRepo = makeRepo(t);
  const claudeDir = makeTempDir(t);
  const installed = installPlugin(claudeDir, { version: kitRepo.git("rev-parse", "--short=12", "HEAD").trim(), source: { source: "git", url: kitRepo.dir } });
  copyKit(installed);
  const older = path.join(path.dirname(installed), "fedcba987654");
  copyKit(older);
  // The ignore file stops the secret scan before it downloads Betterleaks: the other steps are verify.test.ts's.
  const project = makeRepo(t, { "honsha.json": JSON.stringify({ stacks: ["plain"], verify: {} }), ".betterleaksignore": "" });

  const current = await runCopy(older, claudeDir, ["verify"], { cwd: project.dir });
  assert.match(current.stdout, /^ {2}ok {6}kit {7}up to date with main [0-9a-f]{12}$/m, current.stdout + current.stderr);

  kitRepo.commit({ "README.md": "a newer main\n" });
  const behind = await runCopy(older, claudeDir, ["verify"], { cwd: project.dir });
  assert.equal(behind.code, EXIT.failed);
  assert.match(behind.stdout, /^ {2}FAILED {2}kit {7}the kit is behind its main [0-9a-f]{12}: update it, then run verify again$/m, behind.stdout);
  assert.match(behind.stdout, /^ +run `claude plugin update honsha@acme-market`$/m);
});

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
  assert.equal(behind.details[0], "run `claude plugin update honsha@acme-market`");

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

  // git's last line, without the token, control or invisible characters.
  const said = "remote: first\nfatal: unable to access 'https://someone:not-a-real-token@example.org/': \u001b[1mdenied​\u0007";
  const denied = await checkKit(pluginContext(t, token, installPlugin(token, { source }), fakeIo({ run: () => Promise.resolve(result(128, "", said)) })));
  assert.deepEqual(denied.details, [quoted("fatal: unable to access 'https://example.org/': \u001b[1mdenied​\u0007")]);
  assert.doesNotMatch(denied.details.join(""), /[\p{Cc}\p{Default_Ignorable_Code_Point}]/u);
});
