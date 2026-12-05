import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { knownAgent, run, setup, type SetupOptions } from "../../src/commands/host.ts";
import { addRules, ALLOW_RULES, denyRules, readSettings, rulesChange } from "../../src/commands/host/permissions.ts";
import { SHIM, shimFile } from "../../src/commands/host/shim.ts";
import { CliError, EXIT } from "../../src/lib/errors.ts";
import { runSync } from "../../src/lib/exec.ts";
import { makeTempDir } from "../helpers/repo.ts";
import { fakeRunner, ghStatus, type Answer } from "./host-tools/fake.ts";

const AGENT = "acme-agent";

function options(dir: string, more: Partial<SetupOptions> = {}): SetupOptions {
  return {
    dryRun: false,
    agent: AGENT,
    hostDir: path.join(dir, "host"),
    ...more,
  };
}

function capture(): { out: (text: string) => void; text: () => string } {
  let text = "";
  return { out: (more) => (text += more), text: () => text };
}

const EMAIL = `12345+${AGENT}@users.noreply.github.com`;

/** gh signed in as the agent; git without gh's sign-in or an identity (`git config --get` exits 1 when unset). */
const SIGNED_IN: Record<string, Answer> = {
  "gh auth status": ghStatus([{ login: AGENT }]),
  "git config --global --get-all": { code: 1 },
  "gh auth setup-git": {},
  "gh api user": { stdout: `12345\t${AGENT}\n` },
  "git config --global --get": { code: 1 },
  "git config --global user.name": {},
  "git config --global user.email": {},
};

/** git's global identity as `git config --get` prints it. */
function identity(name: string, email: string): Record<string, Answer> {
  return { "git config --global --get user.name": { stdout: `${name}\n` }, "git config --global --get user.email": { stdout: `${email}\n` } };
}

const SET_IDENTITY = [`git config --global user.name ${AGENT}`, `git config --global user.email ${EMAIL}`];

test("the deny rules cover merging, the app's auto-merge, pushing, --no-verify, settings calls, the tokens and PowerShell", () => {
  const rules = denyRules("/home/u/.claude", "/home/u");
  const some = ["Bash(gh pr merge *)", "mcp__ccd_pr__set_auto_merge", "Bash(git push *)", "Bash(* --no-verify*)", "Bash(gh api *-X*)", "Bash(gh auth token*)", "PowerShell"];
  for (const rule of some) {
    assert.ok(rules.includes(rule), rule);
  }
  assert.ok(rules.includes("Read(~/.claude/channels/telegram/.env)"));
});

/**
 * Whether a shell tool's rule matches a command as Claude Code's docs say (permissions, "Match all uses of a tool",
 * "Wildcard patterns" and "PowerShell"): the bare tool name matches every command, `*` is any text, a trailing ` *`
 * that is the rule's only `*` also matches the bare command, and a PowerShell rule ignores case.
 */
function matches(rule: string, tool: "Bash" | "PowerShell", command: string): boolean {
  if (rule === tool) return true;
  const pattern = new RegExp(`^${tool}\\((.*)\\)$`).exec(rule)?.[1];
  if (pattern === undefined) return false;
  const regex = pattern.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*");
  const bare = pattern.endsWith(" *") && pattern.indexOf("*") === pattern.length - 1;
  const flags = tool === "PowerShell" ? "i" : "";
  return new RegExp(`^${regex}$`, flags).test(command) || (bare && new RegExp(`^${regex.slice(0, -3)}$`, flags).test(command));
}

test("a session's own push is denied, forced or not, while the command that has `honsha pr` push is not; PowerShell denies all", () => {
  const rules = denyRules("/home/u/.claude", "/home/u");
  const pushes = ["git push", "git push origin item/1-x", "git push --force", "git push -f origin x", "git push origin +x", "git -C C:/work/x push", "git -C ../x push -u origin x"];
  // `pr` pushes through git with no shell: Claude Code sees only the command that runs `pr` (docs: permissions).
  const allowed = ["honsha pr --body-file -", "honsha pr --body-file C:/notes/body.md", "git status", "git log origin/main..HEAD", "git -C C:/work/x status"];
  for (const command of pushes) assert.ok(rules.some((rule) => matches(rule, "Bash", command)), command);
  for (const command of allowed) assert.ok(!rules.some((rule) => matches(rule, "Bash", command)), command);
  for (const command of [...pushes, ...allowed]) assert.ok(rules.some((rule) => matches(rule, "PowerShell", command)), command);
  // The over-match stated beside the rule: run such a command from its folder.
  assert.ok(rules.some((rule) => matches(rule, "Bash", 'git -C C:/work/x commit -m "fix push y"')));
  assert.ok(!rules.some((rule) => matches(rule, "Bash", 'git commit -m "fix push y"')));
});

test("git's credential commands and gh's git helper, which print the agent's token, are denied, while git's own fetch is not", () => {
  const rules = denyRules("/home/u/.claude", "/home/u");
  const refused = ["git credential fill", "git credential", "git credential-store get", "git credential-manager get", "git -C C:/work/x credential fill", "git -C ../x credential-cache get", "gh auth git-credential get"];
  // git runs gh's helper itself, without a shell: Claude Code sees only the command that runs git (docs: permissions).
  const allowed = ["git fetch origin", "git pull", "git config --global --get-all credential.helper", "gh auth status", "gh auth setup-git"];
  for (const command of refused) assert.ok(rules.some((rule) => matches(rule, "Bash", command)), command);
  for (const command of allowed) assert.ok(!rules.some((rule) => matches(rule, "Bash", command)), command);
});

test("approving or reviewing a PR and signing gh in or switching its account are denied, while gh's status is not", () => {
  const rules = denyRules("/home/u/.claude", "/home/u");
  const refused = [
    "gh pr review --approve",
    "gh pr review 5 --approve -b ok",
    "gh pr review 5 --approve=true",
    "gh pr review -a",
    "gh pr review 5 -a",
    "gh pr review 5 -ab ok",
    "gh pr review 5 -ca",
    "gh pr review -ra",
    "gh pr review 5 -cra",
    "gh pr review 5 -R o/r -rca",
    "gh api repos/o/r/pulls/5/reviews -f event=APPROVE",
    "gh api graphql -f query='mutation { submitPullRequestReview(input: {event: APPROVE}) { clientMutationId } }'",
    "gh api repos/o/r/actions/runs/9/approve",
    "gh auth login",
    "gh auth login --with-token",
    "gh auth switch -u someone",
    "gh pr review 5 --comment -b looks-right",
    "gh pr review 5 -r -b needs-tests",
    "gh pr review 5 -c -b re-approach",
  ];
  const allowed = ["gh pr view 5", "gh auth status", "gh pr checks 5"];
  for (const command of refused) assert.ok(rules.some((rule) => matches(rule, "Bash", command)), command);
  for (const command of allowed) assert.ok(!rules.some((rule) => matches(rule, "Bash", command)), command);
});

test("posting to issues and PRs by hand is denied, as `honsha post` and `honsha pr` do it; reading them is not", () => {
  const rules = denyRules("/home/u/.claude", "/home/u");
  const refused = [
    "gh issue create --title t --body-file b.md",
    "gh issue comment 5 --body ok",
    "gh issue comment https://github.com/o/r/issues/5 -F b.md",
    "gh issue edit 5 --body ok",
    "gh pr comment 5 --edit-last --body ok",
    "gh pr create --fill",
    "gh pr edit 5 --body ok",
    "gh issue close 5 --comment done",
    "gh issue close -c done 5",
    "gh issue reopen 5 -c again",
    "gh pr close 5 -d -c superseded",
    "gh pr reopen 5 --comment=again",
    "gh api repos/o/r/issues -f title=t -f body=b",
    "gh api repos/o/r/issues/5/comments -F body=@b.md",
    "gh api repos/o/r/issues/comments/9 --raw-field body=b",
    "gh api repos/o/r/pulls/5/comments --input b.json",
    "gh api -f body=b repos/o/r/issues/5/comments",
    "gh api graphql -f query='mutation { addComment(input: {subjectId: \"I_1\", body: \"b\"}) { clientMutationId } }'",
  ];
  const allowed = ["gh issue view 5", "gh issue list", "gh issue close 5 --reason completed", "gh pr view 5 --comments", "gh api repos/o/r/issues/5", "gh api repos/o/r/pulls/5/comments --jq .[].body", "gh api graphql -f query='query { viewer { login } }'"];
  for (const command of refused) assert.ok(rules.some((rule) => matches(rule, "Bash", command)), command);
  for (const command of allowed) assert.ok(!rules.some((rule) => matches(rule, "Bash", command)), command);
});

test("the PowerShell tool is denied whole, by its bare name: a merge, the token, the Telegram bot's file built at run time", () => {
  const rules = denyRules("/home/u/.claude", "/home/u");
  assert.deepEqual(rules.filter((rule) => rule.startsWith("PowerShell")), ["PowerShell"]);
  const refused = ["gh pr merge 5 --squash", "git push origin x", "gh auth token", "Get-Content (Join-Path $HOME ('.claude/channels/tele'+'gram/.env'))"];
  for (const command of refused) assert.ok(rules.some((rule) => matches(rule, "PowerShell", command)), command);
});

test("the deny rules cover the host's credential stores, gh's in the folder gh itself picks", () => {
  const home = path.resolve("/home/u");
  const reads = (env: NodeJS.ProcessEnv): string[] =>
    denyRules(path.join(home, ".claude"), home, env).filter((rule) => rule.startsWith("Read("));
  assert.deepEqual(reads({}), [
    "Read(~/.claude/channels/telegram/.env)",
    "Read(~/.claude/.credentials.json)",
    "Read(~/.git-credentials)",
    "Read(~/.ssh/**)",
    "Read(~/.config/git/credentials)",
    "Read(~/.config/gh/hosts.yml)",
  ]);
  // gh's order: GH_CONFIG_DIR, then XDG_CONFIG_HOME, then on Windows APPDATA; an empty variable counts as unset.
  const xdg = path.join(home, "xdg");
  const appData = path.join(home, "AppData", "Roaming");
  assert.deepEqual(reads({ GH_CONFIG_DIR: path.join(home, "gh"), XDG_CONFIG_HOME: xdg }).slice(-2), ["Read(~/xdg/git/credentials)", "Read(~/gh/hosts.yml)"]);
  assert.equal(reads({ GH_CONFIG_DIR: "", XDG_CONFIG_HOME: xdg, APPDATA: appData }).at(-1), "Read(~/xdg/gh/hosts.yml)");
  const windows = process.platform === "win32" ? "Read(~/AppData/Roaming/GitHub CLI/hosts.yml)" : "Read(~/.config/gh/hosts.yml)";
  assert.equal(reads({ XDG_CONFIG_HOME: "", APPDATA: appData }).at(-1), windows);
});

test("a token file outside the home folder gets an absolute rule", () => {
  const outside = path.resolve("/srv/claude");
  const rule = denyRules(outside, path.resolve("/home/u")).find((each) => each.startsWith("Read(")) ?? "";
  assert.match(rule, /^Read\(\/\/([a-z]\/)?srv\/claude\/channels\/telegram\/\.env\)$/);
});

test("the allow rule is Auto-fix's tool alone, named in full", () => {
  assert.deepEqual(ALLOW_RULES, ["mcp__ccd_pr__set_monitor"]);
});

test("rules are appended once to their own list, and the rest of the settings is kept", () => {
  const settings: Record<string, unknown> = { model: "opus", permissions: { allow: ["Bash(ls *)"], deny: ["Bash(rm *)", "Bash(gh pr merge *)"] } };
  const added = addRules(settings, "deny", ["Bash(gh pr merge *)", "Bash(gh secret *)"], "settings.json");
  assert.deepEqual(added, ["Bash(gh secret *)"]);
  assert.deepEqual(addRules(settings, "allow", ["mcp__ccd_pr__set_monitor"], "settings.json"), ["mcp__ccd_pr__set_monitor"]);
  assert.deepEqual(settings, {
    model: "opus",
    permissions: { allow: ["Bash(ls *)", "mcp__ccd_pr__set_monitor"], deny: ["Bash(rm *)", "Bash(gh pr merge *)", "Bash(gh secret *)"] },
  });
  assert.deepEqual(addRules(settings, "deny", ["Bash(gh secret *)"], "settings.json"), []);
  assert.deepEqual(addRules(settings, "allow", ["mcp__ccd_pr__set_monitor"], "settings.json"), []);
});

test("a settings file of an unexpected shape is refused, not rewritten", () => {
  assert.throws(() => addRules({ permissions: { deny: "Bash(x)" } }, "deny", ["Bash(y)"], "s.json"), CliError);
  assert.throws(() => addRules({ permissions: { allow: [1] } }, "allow", ["mcp__a__b"], "s.json"), /"permissions\.allow" must be a list of rules/);
  assert.throws(() => addRules({ permissions: [] }, "deny", ["Bash(y)"], "s.json"), CliError);
});

test("--dry-run prints the changes and writes nothing", async (t) => {
  const dir = makeTempDir(t);
  const opts = options(dir, { dryRun: true });
  const runner = fakeRunner(SIGNED_IN);
  const output = capture();

  assert.equal(await setup(opts, runner.run, output.out), EXIT.ok);
  assert.match(output.text(), /nothing is written/);
  assert.doesNotMatch(output.text(), /rule/, "the kit's rules are not host setup's");
  assert.match(output.text(), /would write the timers' shim/);
  assert.match(output.text(), /would run gh auth setup-git/);
  assert.ok(output.text().includes(`would set git's global user.name to ${AGENT} and user.email to ${EMAIL}`), output.text());
  assert.equal(existsSync(shimFile(opts.hostDir)), false);
  assert.equal(existsSync(path.join(opts.hostDir, "host.json")), false);
  assert.equal(existsSync(path.join(opts.hostDir, "git-identity.honsha.bak")), false);
  assert.ok(!runner.calls.some((call) => call.startsWith("gh auth setup-git")));
  assert.ok(!runner.calls.some((call) => SET_IDENTITY.includes(call)));
});

test("setup writes the shim and the agent, then has nothing left to change", async (t) => {
  const dir = makeTempDir(t);
  const opts = options(dir);
  const runner = fakeRunner(SIGNED_IN);

  assert.equal(await setup(opts, runner.run, capture().out), EXIT.ok);
  assert.equal(readFileSync(shimFile(opts.hostDir), "utf8"), SHIM);
  assert.equal(knownAgent(opts.hostDir), AGENT);
  assert.ok(runner.calls.includes("gh auth setup-git --hostname github.com"));
  for (const call of SET_IDENTITY) assert.ok(runner.calls.includes(call), call);

  const again = fakeRunner({ ...SIGNED_IN, ...identity(AGENT, EMAIL), "git config --global --get-all": { stdout: "\n!gh auth git-credential\n" } });
  const output = capture();
  assert.equal(await setup({ ...opts, agent: undefined }, again.run, output.out), EXIT.ok);
  assert.match(output.text(), /nothing to change/);
  assert.ok(!again.calls.some((call) => call.startsWith("gh auth setup-git")));
  assert.ok(!again.calls.some((call) => SET_IDENTITY.includes(call)));
});

test("git's identity before the first change is kept once; any other identity is set to the agent's again", async (t) => {
  const dir = makeTempDir(t);
  const opts = options(dir);
  const kept = path.join(opts.hostDir, "git-identity.honsha.bak");
  const first = fakeRunner({ ...SIGNED_IN, ...identity("A Person", "person@example.org") });
  assert.equal(await setup(opts, first.run, capture().out), EXIT.ok);
  for (const call of SET_IDENTITY) assert.ok(first.calls.includes(call), call);
  const previous = { "user.name": "A Person", "user.email": "person@example.org" };
  assert.deepEqual(JSON.parse(readFileSync(kept, "utf8")), previous);

  // Only the email differs: both values are written again, and the first identity stays the one kept.
  const later = fakeRunner({ ...SIGNED_IN, ...identity(AGENT, "other@example.org") });
  const output = capture();
  assert.equal(await setup(opts, later.run, output.out), EXIT.ok);
  assert.match(output.text(), /done: set git's global user\.name/);
  for (const call of SET_IDENTITY) assert.ok(later.calls.includes(call), call);
  assert.deepEqual(JSON.parse(readFileSync(kept, "utf8")), previous);
});

test("git's identity is left alone when GitHub does not answer with the agent's login and id, or git config fails", async (t) => {
  const dir = makeTempDir(t);
  const noId = fakeRunner({ ...SIGNED_IN, "gh api user": { code: 1, stderr: "HTTP 401: Bad credentials" } });
  await assert.rejects(setup(options(dir), noId.run, capture().out), /gh api user failed \(exit 1\): HTTP 401: Bad credentials/);
  assert.ok(noId.calls.includes("gh api user --jq [.id, .login] | @tsv"));
  const badId = fakeRunner({ ...SIGNED_IN, "gh api user": { stdout: `12345 x\t${AGENT}\n` } });
  await assert.rejects(setup(options(dir), badId.run, capture().out), /no account id for the agent: its answer is not the agent's login and id/);
  // gh's account list says the agent, GitHub's answer another account: refused, and that account is not printed.
  const other = fakeRunner({ ...SIGNED_IN, "gh api user": { stdout: "999\tsomeone\n" } });
  await assert.rejects(setup(options(dir), other.run, capture().out), (error: unknown) => error instanceof CliError && !error.message.includes("someone"));
  // A login that could pass for an option never reaches git: GitHub's answer is not it.
  const odd = "--global";
  const badLogin = fakeRunner({ ...SIGNED_IN, "gh auth status": ghStatus([{ login: odd }]) });
  await assert.rejects(setup(options(dir, { agent: odd }), badLogin.run, capture().out), (error: unknown) => error instanceof CliError && !error.message.includes(odd));
  const broken = fakeRunner({ ...SIGNED_IN, "git config --global --get": { code: 3, stderr: "fatal: bad config line 1" } });
  await assert.rejects(setup(options(dir), broken.run, capture().out), /git config --global --get user\.name failed \(exit 3\): fatal: bad config line 1/);
  for (const runner of [noId, badId, other, badLogin, broken]) assert.ok(!runner.calls.some((call) => SET_IDENTITY.includes(call)));
  assert.equal(existsSync(path.join(dir, "host", "git-identity.honsha.bak")), false);
});

test("a failing git config stops setup with git's message", async (t) => {
  const dir = makeTempDir(t);
  const runner = fakeRunner({ ...SIGNED_IN, "git config --global user.name": { code: 4, stderr: "error: could not lock config file" } });
  await assert.rejects(setup(options(dir), runner.run, capture().out), /git config --global user\.name failed \(exit 4\): error: could not lock config file/);
});

test("the kit's missing rules are added to the settings, which keep the rest and one copy of the first file", (t) => {
  const settingsFile = path.join(makeTempDir(t), "claude", "settings.json");
  const first = JSON.stringify({ model: "opus", permissions: { deny: ["Bash(rm *)"] } });
  mkdirSync(path.dirname(settingsFile), { recursive: true });
  writeFileSync(settingsFile, first);
  const change = rulesChange(settingsFile);
  const deny = denyRules(path.dirname(settingsFile));
  assert.deepEqual(change?.added, [...deny.map((rule) => `deny ${rule}`), "allow mcp__ccd_pr__set_monitor"]);
  change?.apply();
  assert.deepEqual(readSettings(settingsFile), { model: "opus", permissions: { deny: ["Bash(rm *)", ...deny], allow: ["mcp__ccd_pr__set_monitor"] } });
  // The app's auto-merge switch is written as denied, beside Auto-fix's allowed one.
  assert.match(readFileSync(settingsFile, "utf8"), /"deny": \[[^\]]*"mcp__ccd_pr__set_auto_merge"/);
  assert.equal(readFileSync(`${settingsFile}.honsha.bak`, "utf8"), first);
  assert.equal(rulesChange(settingsFile), undefined);
});

test("a missing settings file is created, with no copy", (t) => {
  const settingsFile = path.join(makeTempDir(t), "claude", "settings.json");
  rulesChange(settingsFile)?.apply();
  assert.ok(existsSync(settingsFile));
  assert.equal(existsSync(`${settingsFile}.honsha.bak`), false);
});

test("a broken settings file is refused and left as it is", (t) => {
  const settingsFile = path.join(makeTempDir(t), "settings.json");
  writeFileSync(settingsFile, "{ not json");
  assert.throws(() => rulesChange(settingsFile), CliError);
  assert.equal(readFileSync(settingsFile, "utf8"), "{ not json");
});

test("when gh is signed in as someone else, the person is told what to run and git is left alone", async (t) => {
  const dir = makeTempDir(t);
  const runner = fakeRunner({ ...SIGNED_IN, "gh auth status": ghStatus([{ login: "someone" }]) });
  const output = capture();
  assert.equal(await setup(options(dir), runner.run, output.out), EXIT.failed);
  assert.match(output.text(), /gh auth login --hostname github\.com/);
  assert.match(output.text(), /gh auth logout --hostname github\.com --user someone/);
  assert.ok(!runner.calls.some((call) => call.startsWith("gh auth setup-git")));
  assert.ok(!runner.calls.some((call) => call.startsWith("gh api user") || call.startsWith("git config --global user.")));
});

test("an agent account that is not the active one is switched to by the person", async (t) => {
  const dir = makeTempDir(t);
  const status = ghStatus([{ login: "someone", active: true }, { login: AGENT, active: false }]);
  const output = capture();
  assert.equal(await setup(options(dir), fakeRunner({ ...SIGNED_IN, "gh auth status": status }).run, output.out), EXIT.failed);
  assert.match(output.text(), new RegExp(`gh auth switch --hostname github\\.com --user ${AGENT}`));
});

test("without an agent login, setup asks for one", async (t) => {
  const dir = makeTempDir(t);
  const output = capture();
  assert.equal(await setup(options(dir, { agent: undefined }), fakeRunner(SIGNED_IN).run, output.out), EXIT.failed);
  assert.match(output.text(), /--agent <the agent's GitHub login>/);
});

test("the shim runs the CLI of the plugin installed at user scope", async (t) => {
  const dir = makeTempDir(t);
  const opts = options(dir);
  await setup(opts, fakeRunner(SIGNED_IN).run, capture().out);
  const claude = path.join(dir, "claude");
  const plugin = path.join(claude, "plugins", "cache", "honsha", "honsha", "abcdef123456");
  mkdirSync(path.join(plugin, "src"), { recursive: true });
  writeFileSync(path.join(plugin, "src", "cli.ts"), 'process.stdout.write(`cli:${process.argv.slice(2).join(",")}`);\n');
  const installed = (scope: string): string =>
    JSON.stringify({ version: 2, plugins: { "honsha@honsha": [{ scope, installPath: plugin, version: "abcdef123456" }] } });
  const env = { ...process.env, CLAUDE_CONFIG_DIR: claude };
  const shim = shimFile(opts.hostDir);

  writeFileSync(path.join(claude, "plugins", "installed_plugins.json"), installed("project"));
  const missing = runSync(process.execPath, [shim, "check"], { env });
  assert.equal(missing.code, 1);
  assert.match(missing.stderr, /not installed at user scope/);

  writeFileSync(path.join(claude, "plugins", "installed_plugins.json"), installed("user"));
  const found = runSync(process.execPath, [shim, "check", "--all"], { env });
  assert.equal(found.code, 0, found.stderr);
  assert.equal(found.stdout, "cli:check,--all");
});

test("host without the setup sub-command is a usage error", async () => {
  await assert.rejects(run([]), (error: unknown) => error instanceof CliError && error.code === EXIT.usage);
  await assert.rejects(run(["setup", "--nope"]), (error: unknown) => error instanceof CliError && error.code === EXIT.usage);
});
