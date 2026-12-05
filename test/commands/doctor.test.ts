import assert from "node:assert/strict";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { doctor, type DoctorOptions } from "../../src/commands/doctor.ts";
import { check, guarded, type Check } from "../../src/commands/doctor/checklist.ts";
import { checkClaude, checkHostSetup, checkLint, checkNames, checkNode, checkPlugin, checkRules, checkSignIn, checkToken, CLAUDE_MINIMUM, parseExpiry, type DoctorIo } from "../../src/commands/doctor/checks.ts";
import { checkContext, PROBE_ARGS } from "../../src/commands/doctor/context-probe.ts";
import { setup, shimChange } from "../../src/commands/host.ts";
import { denyRules, rulesChange } from "../../src/commands/host/permissions.ts";
import { shimFile } from "../../src/commands/host/shim.ts";
import { contextMarker } from "../../src/lib/context.ts";
import { EXIT } from "../../src/lib/errors.ts";
import { kitRepo, type InstalledPlugin } from "../../src/lib/kit.ts";
import { hostNames, recordPrinted } from "../../src/lib/names.ts";
import { KIT_ROOT } from "../../src/lib/paths.ts";
import { makeRepo, makeTempDir } from "../helpers/repo.ts";
import { fakeRunner, ghStatus, type Answer } from "./host-tools/fake.ts";

const AGENT = "acme-agent";
const NOW = new Date("2026-12-02T10:00:00Z");
const MAIN = "abcdef1234567890abcdef1234567890abcdef12";
const CORE = "# Core rules\n\n- A rule.\n\n## Sources\n\n- https://example.org/source\n";
const MARKER = contextMarker("# Core rules\n\n- A rule.");

const LINTED = "/tmp/x/floating.ts:2:1: error typescript(no-floating-promises): Promises must be awaited\n";

/** Programs answered by command line; pnpm and pnpm dlx as the programs "pnpm" and "dlx". */
function io(answers: Record<string, Answer>, out: string[] = []): DoctorIo & { calls: string[] } {
  const runner = fakeRunner({ "pnpm --version": { stdout: "12.25.1\n" }, dlx: { code: 1, stdout: LINTED }, ...answers });
  return {
    run: runner.run,
    pnpm: (args, options) => runner.run("pnpm", args, options),
    dlx: (args, options) => runner.run("dlx", args, options),
    now: () => NOW,
    out: (text) => out.push(text),
    calls: runner.calls,
  };
}

/** gh's `--include` output: the headers, then the body. */
function tokenAnswer(expiry: string | undefined, scopes = "read:org, repo, workflow"): Answer {
  const header = expiry === undefined ? "" : `Github-Authentication-Token-Expiration: ${expiry}\r\n`;
  return { stdout: `HTTP/2.0 200 OK\r\n${header}X-Oauth-Scopes: ${scopes}\r\n\r\n{"login":"BODY-LOGIN"}` };
}

/** The plugin installed at user scope from the marketplace "honsha" (GitHub org/kit), recorded in `claudeDir`. */
function makePlugin(claudeDir: string): InstalledPlugin {
  const version = MAIN.slice(0, 12);
  const plugins = path.join(claudeDir, "plugins");
  const installPath = path.join(plugins, "cache", "honsha", "honsha", version);
  mkdirSync(path.join(installPath, "standards"), { recursive: true });
  writeFileSync(path.join(installPath, "standards", "core.md"), CORE);
  const install = { scope: "user", installPath, version, installedAt: NOW.toISOString(), lastUpdated: NOW.toISOString(), gitCommitSha: MAIN };
  writeFileSync(path.join(plugins, "installed_plugins.json"), JSON.stringify({ version: 2, plugins: { "honsha@honsha": [install] } }));
  const marketplace = { source: { source: "github", repo: "org/kit" }, installLocation: path.join(plugins, "marketplaces", "honsha"), lastUpdated: NOW.toISOString() };
  writeFileSync(path.join(plugins, "known_marketplaces.json"), JSON.stringify({ honsha: marketplace }));
  return { id: "honsha@honsha", marketplace: "honsha", version, installPath };
}

test("an error a check throws becomes its fail, quoted", async () => {
  const line = await guarded("plugin", () => {
    throw new Error(`\u2066${"e".repeat(300)}\nat stack`);
  });
  assert.deepEqual(line, check("fail", "plugin", `${"e".repeat(199)}… (control or invisible characters removed: 1)`));
});

test("node must be 26.13 or later", () => {
  assert.equal(checkNode("v26.13.0").status, "ok");
  assert.equal(checkNode("v27.1.0").status, "ok");
  assert.equal(checkNode("v26.12.9").status, "fail");
});

test("Claude Code must be the kit's minimum or later, and a version doctor cannot read fails", () => {
  assert.deepEqual(CLAUDE_MINIMUM, [2, 1, 295]);
  for (const said of ["2.1.295 (Claude Code)", "2.1.1000 (Claude Code)", "2.2.0", "3.0.0 (Claude Code)"])
    assert.deepEqual(checkClaude(said), check("ok", "claude", said), said);
  for (const said of ["2.1.294 (Claude Code)", "2.0.999", "1.9.400"]) {
    const below = checkClaude(said);
    assert.deepEqual([below.status, below.details], ["fail", ["claude update"]], said);
    assert.match(below.summary, /: the kit needs Claude Code 2\.1\.295 or later, whose failing hooks refuse the call$/);
  }
  for (const said of ["", "Claude Code", "v2.1.300", "2.1", "2.1.300.1", `2.1.${"9".repeat(20)}`]) {
    const unread = checkClaude(said);
    assert.equal(unread.status, "fail", said);
    assert.match(unread.summary, /^no version in its answer ".*": the kit needs Claude Code 2\.1\.295 or later$/, said);
  }
});

test("the token expiry header is read in UTC and with an offset", () => {
  assert.equal(parseExpiry("2027-02-23 23:00:00 UTC").toISOString(), "2027-02-23T23:00:00.000Z");
  assert.equal(parseExpiry("2027-02-23 16:00:00 -0700").toISOString(), "2027-02-23T23:00:00.000Z");
  assert.ok(Number.isNaN(parseExpiry("soon").getTime()));
});

test("the token warns 14 days ahead, fails once expired, and never prints the response body", async () => {
  const at = async (expiry: string | undefined) => checkToken(io({ "gh api --include user": tokenAnswer(expiry) }).run, NOW);
  const far = await at("2027-03-01 00:00:00 UTC");
  assert.equal(far.status, "ok");
  assert.match(far.summary, /2027-03-01, in 88 days/);
  assert.equal((await at("2026-12-12 00:00:00 UTC")).status, "warn");
  assert.equal((await at("2026-11-30 00:00:00 UTC")).status, "fail");
  const none = await at(undefined);
  assert.equal(none.status, "warn");
  assert.doesNotMatch(JSON.stringify([far, none]), /BODY-LOGIN/);
  assert.equal((await checkToken(io({ "gh api --include user": { code: 1 } }).run, NOW)).status, "fail");
});

test("an unreadable or garbled expiry warns without printing the header's value", async () => {
  for (const expiry of ["soon", "\u001b[31m2027-03-01 00:00:00 UTC"]) {
    const unreadable = await checkToken(io({ "gh api --include user": tokenAnswer(expiry) }).run, NOW);
    assert.equal(unreadable.status, "warn");
    assert.equal(unreadable.summary, "cannot read the expiry GitHub reports; scopes read:org, repo, workflow");
    assert.doesNotMatch(JSON.stringify(unreadable), /soon|\\u001b|2027-03-01/);
  }
});

test("the token's scopes must be §14's: a missing one fails and an extra one warns, each named", async () => {
  const at = async (scopes: string, expiry = "2027-03-01 00:00:00 UTC") => checkToken(io({ "gh api --include user": tokenAnswer(expiry, scopes) }).run, NOW);
  const exact = await at("workflow, repo, read:org");
  assert.equal(exact.status, "ok");
  assert.equal(exact.summary, "expires on 2027-03-01, in 88 days; scopes workflow, repo, read:org");
  assert.deepEqual(exact.details, []);

  const missing = await at("read:org, repo");
  assert.equal(missing.status, "fail");
  assert.deepEqual(missing.details, ["missing the scope workflow (§14)"]);

  const extra = await at("admin:org, read:org, repo, security_events, workflow");
  assert.equal(extra.status, "warn");
  assert.deepEqual(extra.details, ["the scope admin:org is not one of §14's", "the scope security_events is not one of §14's"]);

  const both = await at("admin:org, repo, workflow");
  assert.equal(both.status, "fail");
  assert.deepEqual(both.details, ["missing the scope read:org (§14)", "the scope admin:org is not one of §14's"]);

  assert.equal((await at("read:org, repo, workflow, gist", "2026-11-30 00:00:00 UTC")).status, "fail");
  // No scopes header: no scope at all.
  const none = await checkToken(io({ "gh api --include user": { stdout: "HTTP/2.0 200 OK\r\n\r\n{}" } }).run, NOW);
  assert.equal(none.status, "fail");
  assert.match(none.summary, /; scopes none$/);
  assert.equal(none.details.length, 3);
  const garbled = await at("repo, \u001b[31mworkflow");
  assert.equal(garbled.status, "fail");
  assert.equal(garbled.summary, "cannot read the scopes GitHub reports");
  assert.doesNotMatch(JSON.stringify(garbled), /\\u001b/);
});

/** gh's account id for the agent, and git's global identity the agent's. */
const AGENT_IDENTITY: Record<string, Answer> = {
  "gh api user": { stdout: `12345\t${AGENT}\n` },
  "git config --global --get user.name": { stdout: `${AGENT}\n` },
  "git config --global --get user.email": { stdout: `12345+${AGENT}@users.noreply.github.com\n` },
};

test("the sign-in passes only for the agent, alone, with git using gh", async () => {
  const helper = { stdout: "!gh auth git-credential\n" };
  const signIn = (accounts: Parameters<typeof ghStatus>[0], agent: string | undefined, git: Answer = helper) =>
    checkSignIn(io({ ...AGENT_IDENTITY, "gh auth status": ghStatus(accounts), "git config --global --get-all": git }).run, agent);

  assert.equal((await signIn([{ login: AGENT }], AGENT)).status, "ok");
  assert.equal((await signIn([{ login: "someone" }], AGENT)).status, "fail");
  assert.equal((await signIn([], AGENT)).status, "fail");
  assert.equal((await signIn([{ login: AGENT }], undefined)).status, "warn");
  const extra = await signIn([{ login: AGENT }, { login: "someone", active: false }], AGENT);
  assert.equal(extra.status, "warn");
  assert.match(extra.details.join("\n"), /someone/);
  assert.equal((await signIn([{ login: AGENT, tokenSource: "oauth_token" }], AGENT)).status, "warn");
  assert.equal((await signIn([{ login: AGENT }], AGENT, { code: 1 })).status, "warn");
});

test("the sign-in warns when git's global identity is not the agent's, without printing it", async () => {
  const signIn = async (more: Record<string, Answer>) =>
    checkSignIn(io({ ...AGENT_IDENTITY, "gh auth status": ghStatus([{ login: AGENT }]), "git config --global --get-all": { stdout: "!gh auth git-credential\n" }, ...more }).run, AGENT);
  const person = await signIn({ "git config --global --get user.name": { stdout: "A Person\n" }, "git config --global --get user.email": { stdout: "person@example.org\n" } });
  assert.equal(person.status, "warn");
  assert.deepEqual(person.details, ["git's global user.name and user.email are not the agent's: honsha host setup"]);
  assert.doesNotMatch(JSON.stringify(person), /A Person|person@example\.org/);
  // The agent's login with another id in the email is not the agent's identity.
  assert.equal((await signIn({ "gh api user": { stdout: `999\t${AGENT}\n` } })).status, "warn");
  assert.equal((await signIn({ "git config --global --get user.email": { code: 1 } })).status, "warn");
  const failed = await signIn({ "gh api user": { code: 1, stderr: "HTTP 401: Bad credentials\nmore" } });
  assert.equal(failed.status, "fail");
  assert.deepEqual(failed.details, ["gh api user failed (exit 1): HTTP 401: Bad credentials"]);
  const other = await signIn({ "gh api user": { stdout: "999\tsomeone\n" } });
  assert.equal(other.status, "fail");
  assert.deepEqual(other.details, ["gh api user gave no account id for the agent: its answer is not the agent's login and id"]);
  assert.doesNotMatch(JSON.stringify(other), /someone/);
});

test("the sign-in says when gh cannot confirm the agent's identity, keeps its other problems, and quotes the error", async () => {
  const answers: Record<string, Answer> = {
    "gh auth status": ghStatus([{ login: AGENT, tokenSource: "oauth_token" }, { login: "someone", active: false }]),
    "git config --global --get-all": { code: 1 },
    "gh api user": { code: 1, stderr: "\u001b[31merror connecting\u200B to api.github.com\u0007" },
  };
  const line = await checkSignIn(io(answers).run, AGENT);
  assert.equal(line.status, "fail");
  assert.equal(line.summary, `gh is signed in as ${AGENT}, but the agent's identity cannot be confirmed`);
  assert.deepEqual(line.details, [
    "gh also holds someone: sign it out (§13)",
    "the agent's token comes from oauth_token, not the OS keyring",
    "git does not use gh's sign-in: honsha host setup",
    "gh api user failed (exit 1): error connecting to api.github.com (control or invisible characters removed: 7)",
  ]);
  const long = await checkSignIn(io({ ...answers, "gh api user": { code: 1, stderr: "x".repeat(5_000) } }).run, AGENT);
  const said = "gh api user failed (exit 1): ";
  assert.equal(long.details.at(-1), `${said}${"x".repeat(200 - said.length)}…`);
});

test("the pinned lint must run here and report a floating promise, as verify runs it", async () => {
  const ran = io({});
  const ok = await checkLint(ran, KIT_ROOT);
  assert.equal(ok.status, "ok", ok.summary);
  const call = ran.calls.find((line) => line.startsWith("dlx ")) ?? "";
  assert.match(call, /--package=oxlint@\S+ --package=oxlint-tsgolint@\S+ oxlint -c \S+oxlintrc\.jsonc .*floating\.ts$/);

  const blocked = { code: 1, stderr: "Error: An Application Control policy has blocked this file.\nat tsgolint.exe" };
  const refused = await checkLint(io({ dlx: blocked }), KIT_ROOT);
  assert.equal(refused.status, "fail");
  assert.match(refused.summary, /did not report typescript\(no-floating-promises\) \(exit 1\)/);
  assert.match(refused.details.join("\n"), /Application Control policy has blocked this file/);
  assert.equal((await checkLint(io({ dlx: { code: 0 } }), KIT_ROOT)).status, "fail");
  // Its last lines are a program's output: each is quoted, capped and without control and invisible characters.
  const dirty = { code: 1, stderr: `first\n\u{1b}[2J\u{202E}broken${"!".repeat(300)}\r\nlast\r\n` };
  const shown = `broken${"!".repeat(189)}… (control or invisible characters removed: 5)`;
  assert.deepEqual((await checkLint(io({ dlx: dirty }), KIT_ROOT)).details, ["first", shown, "last"]);
});

// A pnpm dlx path as Node printed it on Windows, for an invented user.
const cached = (user: string, ...rest: string[]): string => ["C:", "Users", user, "AppData", "Local", "pnpm-cache", "dlx", "0a1b", "node_modules", ...rest].join("\\");

test("the lint line names a program the system refused to start, which Node's error names only above its last lines", async () => {
  const binary = [".pnpm", "@oxlint-tsgolint+win32-x64@7.0.2008", "node_modules", "@oxlint-tsgolint", "win32-x64", "tsgolint.exe"];
  const stack = ["Object.spawnSync", "spawnSync", "Object.execFileSync", "Object.<anonymous>", "Module._compile", "Object..js", "Module.load"];
  const props = ["errno: -4094,", "code: 'UNKNOWN',", "syscall: 'spawnSync…',", "path: '…',", "spawnargs: [ 'headless' ],", "error: [Circular *1],", "status: null,", "pid: 0"];
  const lines = (program: string): string[] => {
    const error = [`<ref *1> Error: spawnSync ${program} UNKNOWN`, ...stack.map((at) => `    at ${at}`), "    at Module._load {", ...props.map((prop) => `  ${prop}`), "}"];
    return [`${cached("dev", "oxlint-tsgolint", "bin", "tsgolint.js")}:18`, "    throw e;", "    ^", ...error, "Node.js v26.13.0"];
  };
  const said = { code: 1, stdout: 'Error running tsgolint: "exit status: exit code: 1"\n' };
  const lint = async (program: string, eol: string): Promise<Check> => await checkLint(io({ dlx: { ...said, stderr: lines(program).join(eol) } }), KIT_ROOT);
  const exe = cached("dev", ...binary);
  for (const eol of ["\n", "\r\n"]) {
    const refused = await lint(exe, eol);
    assert.equal(refused.status, "fail");
    assert.equal(refused.summary, "the system refused to start tsgolint.exe, as application control such as Smart App Control does");
    assert.deepEqual(refused.details, [exe, "Windows hosts run with Smart App Control off: README, Install"]);
  }
  // A path too long to quote whole keeps its end, with the program's name.
  const longer = cached("d".repeat(80), ...binary);
  const long = await lint(longer, "\n");
  assert.match(long.summary, /refused to start tsgolint\.exe,/);
  assert.equal(long.details[0], `…${longer.slice(-199)}`);
  assert.equal(long.details[0]?.length, 200);
});

test("the lint line names a binding the system refused to load, which oxlint's loader nests in Node's error", async () => {
  const binding = cached("dev", ".pnpm", "@oxlint+binding-win32-x64-msvc@1.95.0", "node_modules", "@oxlint", "binding-win32-x64-msvc", "oxlint.win32-x64-msvc.node");
  const loader = cached("dev", ".pnpm", "oxlint@1.95.0", "node_modules", "oxlint", "dist", "bindings.js");
  const url = `file:///${loader.replaceAll("\\", "/")}`;
  // Node's error as oxlint 1.95.0's loader threw it on Windows: each load it tried is the cause of the next, nested.
  const stack = (pad: string): string[] => [`${pad}    at ${url}:402:15`, `${pad}    ... 5 lines matching cause stack trace ...`, `${pad}    at async asyncRunEntryPointWithESMLoader (node:internal/modules/run_main:105:5) {`];
  const missing = (pad: string, module: string): string[] => [`${pad}cause: Error: Cannot find module '${module}'`, `${pad}Require stack:`, `${pad}- ${loader}`, ...stack(pad)];
  const top = ["Error: Cannot find native binding. npm has a bug related to optional dependencies", `    at ${url}:469:31`, "    at ModuleJob.run (node:internal/modules/esm/module_job:569:25)"];
  const close = ["          cause: null", "        }", "      }", "    }", "  }", "}", "", "Node.js v26.13.0"];
  // Node's ERR_DLOPEN_FAILED gives the system's reason, which ends in CRLF, then the path it loaded, namespaced.
  const refusal = (reason: string): string[] => [`      cause: Error: ${reason}\r`, `      \\\\?\\${binding}`, ...stack("      ")];
  const lines = (reason: string): string[] => [`${url}:469`, "", ...top, ...missing("  ", "@oxlint/binding-wasm32-wasi"), ...missing("    ", "./oxlint.wasi.cjs"), ...refusal(reason), ...missing("        ", "./oxlint.win32-x64-msvc.node"), ...close];
  // The system's reason is in its own language: English, or Italian as on a host set to it.
  for (const reason of ["An Application Control policy has blocked this file.", "Un criterio di controllo dell'applicazione ha bloccato il file."])
    for (const eol of ["\n", "\r\n"]) {
      const refused = await checkLint(io({ dlx: { code: 1, stderr: lines(reason).join(eol) } }), KIT_ROOT);
      assert.equal(refused.status, "fail");
      assert.equal(refused.summary, `the system refused to load oxlint.win32-x64-msvc.node: ${reason}`);
      assert.deepEqual(refused.details, [binding, "Windows hosts run with Smart App Control off: README, Install"]);
    }
  // The reason is the system's text: quoted, without control and invisible characters.
  const dirty = await checkLint(io({ dlx: { code: 1, stderr: lines("\u{1b}[2J\u{202E}blocked").join("\n") } }), KIT_ROOT);
  assert.equal(dirty.summary, "the system refused to load oxlint.win32-x64-msvc.node: blocked (control or invisible characters removed: 5)");
});

test("the plugin is compared with the main of its marketplace's repository", async (t) => {
  const claudeDir = makeTempDir(t);
  const plugin = makePlugin(claudeDir);
  const answers = (main: string): Record<string, Answer> => ({
    "git ls-remote https://github.com/org/kit.git refs/heads/main": { stdout: `${main}\trefs/heads/main\n` },
  });
  assert.equal((await checkPlugin(io(answers(MAIN)).run, claudeDir, plugin)).status, "ok");
  const behind = await checkPlugin(io(answers("1".repeat(40))).run, claudeDir, plugin);
  assert.equal(behind.status, "warn");
  assert.match(behind.details.join("\n"), /claude plugin update honsha@honsha/);
  const unreachable = await checkPlugin(io({ "git ls-remote": { code: 128, stderr: "fatal: unable to access" } }).run, claudeDir, plugin);
  assert.equal(unreachable.status, "warn");
  assert.match(unreachable.summary, /cannot read the main of https:\/\/github\.com\/org\/kit\.git/);
  assert.equal((await checkPlugin(io({}).run, claudeDir, undefined)).status, "fail");
  writeFileSync(path.join(claudeDir, "settings.json"), JSON.stringify({ enabledPlugins: { "honsha@honsha": false } }));
  assert.equal((await checkPlugin(io({}).run, claudeDir, plugin)).status, "fail");
});

test("the context check asks a headless session once a day, and fails when the marker is missing", async (t) => {
  const dir = makeTempDir(t);
  const plugin = makePlugin(path.join(dir, "claude"));
  const hostDir = path.join(dir, "host");
  let input: string | undefined;
  const answers = (answer: string): Record<string, Answer> => ({
    "git init --quiet": {},
    [`claude ${PROBE_ARGS.join(" ")}`]: (options) => {
      input = options?.input;
      return { stdout: answer };
    },
  });

  // The default model: haiku answered NONE while the hook's output held the marker.
  assert.ok(!PROBE_ARGS.includes("--model"));
  const first = io(answers(`${MARKER}\n`));
  assert.equal((await checkContext(first, plugin, hostDir, false)).status, "ok");
  assert.match(input ?? "", /honsha-context-/);
  assert.ok(existsSync(path.join(hostDir, "doctor.json")));

  const later = io(answers("NONE"));
  assert.equal((await checkContext(later, plugin, hostDir, false)).status, "ok");
  assert.ok(!later.calls.some((call) => call.startsWith("claude")));

  const forced = await checkContext(io(answers("NONE")), plugin, hostDir, true);
  assert.equal(forced.status, "fail");
  assert.match(forced.details.join("\n"), new RegExp(`expected ${MARKER}; it answered: NONE`));
  assert.equal((await checkContext(io({}), undefined, hostDir, true)).status, "fail");
});

/** What the names line asks GitHub: the host's list, and when HONSHA_NAMES of org/kit was stored. */
function namesAnswers(stored: string, repos = "org/kit\nwidgetco/portal\n"): Record<string, Answer> {
  return {
    "gh api --paginate user/repos?per_page=100 --jq .[].full_name": { stdout: repos },
    "gh api user --jq .login": { stdout: `${AGENT}\n` },
    "gh api --include rate_limit --jq .rate.reset": { stdout: "HTTP/2.0 200 OK\r\nDate: Wed, 02 Dec 2026 10:00:00 GMT\r\n\r\n0\n" },
    "gh api repos/org/kit/environments/names/secrets/HONSHA_NAMES --jq .updated_at": { stdout: `${stored}\n` },
  };
}

/** names.txt in `hostDir`, and the list printed at 10:00 on GitHub's clock, as `names --list` records it. */
async function printList(hostDir: string): Promise<void> {
  mkdirSync(hostDir, { recursive: true });
  writeFileSync(path.join(hostDir, "names.txt"), "Pat Doe\n");
  const gh = (args: readonly string[]) => io(namesAnswers("")).run("gh", args);
  await recordPrinted(gh, hostDir, await hostNames(gh, hostDir));
}

test("the names line reports a CI list stored before the host's list was printed, and prints no name", async (t) => {
  const dir = makeTempDir(t);
  const plugin = makePlugin(path.join(dir, "claude"));
  const hostDir = path.join(dir, "host");
  await printList(hostDir);
  const repo = kitRepo(path.join(dir, "claude"), plugin);
  assert.equal(repo, "org/kit");

  const current = await checkNames(io(namesAnswers("2026-12-02T10:05:00Z")).run, hostDir, repo);
  assert.equal(current.status, "ok", current.summary);
  const behind = await checkNames(io(namesAnswers("2026-12-01T18:00:00Z")).run, hostDir, repo);
  assert.equal(behind.status, "warn");
  assert.match(behind.summary, /HONSHA_NAMES in org\/kit may lack this host's list: the list was printed after HONSHA_NAMES was last stored/);
  assert.match(behind.details.join("\n"), /README, The names check/);
  const grown = await checkNames(io(namesAnswers("2026-12-02T10:05:00Z", "org/kit\nwidgetco/portal\nacme/shop\n")).run, hostDir, repo);
  assert.equal(grown.status, "warn");
  assert.match(grown.summary, /this host's list changed since `honsha names --list` last printed it/);
  assert.doesNotMatch(JSON.stringify([current, behind, grown]), /Pat|Doe|widgetco|portal|acme|shop/i);

  assert.equal((await checkNames(io({}).run, hostDir, undefined)).status, "fail");
});

test("the kit's repository comes from a GitHub marketplace or a local clone whose origin is on GitHub, and is a strict owner/name", (t) => {
  const claudeDir = makeTempDir(t);
  const plugin = makePlugin(claudeDir);
  const repoOf = (source: Record<string, string>): string | undefined => {
    writeFileSync(path.join(claudeDir, "plugins", "known_marketplaces.json"), JSON.stringify({ honsha: { source } }));
    return kitRepo(claudeDir, plugin);
  };
  assert.equal(repoOf({ source: "github", repo: "org/kit" }), "org/kit");
  assert.equal(repoOf({ source: "git", url: "https://github.com/org/kit" }), "org/kit");
  assert.equal(repoOf({ source: "git", url: "git@github.com:org/kit.git" }), "org/kit");
  const clone = makeRepo(t);
  clone.git("remote", "add", "origin", "https://github.com/org/kit.git");
  assert.equal(repoOf({ source: "directory", path: clone.dir }), "org/kit");
  assert.equal(repoOf({ source: "directory", path: makeTempDir(t) }), undefined, "a folder that is no clone");
  const inside = path.join(clone.dir, "marketplace");
  mkdirSync(inside);
  assert.equal(repoOf({ source: "directory", path: inside }), undefined, "a folder inside a clone is not the clone");
  assert.equal(repoOf({ source: "git", url: "https://gitlab.example.org/org/kit.git" }), undefined);
  assert.equal(repoOf({ source: "github", repo: "org/.." }), undefined);
  assert.equal(repoOf({ source: "git", url: "https://someone@github.com/org/kit.git" }), "org/kit", "a URL with a user part, which stays unread");
});

test("a rule missing from the settings is named, with who writes it; host setup is only the shim", async (t) => {
  const dir = makeTempDir(t);
  const settingsFile = path.join(dir, "claude", "settings.json");
  const hostDir = path.join(dir, "host");
  mkdirSync(path.dirname(settingsFile), { recursive: true });
  writeFileSync(settingsFile, JSON.stringify({ permissions: { deny: denyRules(path.dirname(settingsFile)) } }));

  const rules = checkRules(settingsFile);
  assert.deepEqual([rules.status, rules.summary, rules.details], ["warn", `1 missing from ${settingsFile}: a session's start writes them, or says why it cannot`, ["allow mcp__ccd_pr__set_monitor"]]);
  writeFileSync(settingsFile, "{ not json");
  assert.throws(() => checkRules(settingsFile));

  const setup = await checkHostSetup(io({}).run, hostDir, false);
  assert.deepEqual([setup.status, setup.summary, setup.details], ["warn", "not up to date: run honsha host setup", [`write the timers' shim ${shimFile(hostDir)}`]]);
  await shimChange(hostDir)?.apply();
  assert.equal((await checkHostSetup(io({}).run, hostDir, false)).status, "ok");
});

test("doctor prints the checklist and exits 1 only when a line fails", async (t) => {
  const dir = makeTempDir(t);
  const options: DoctorOptions = {
    forceContext: false,
    hostDir: path.join(dir, "host"),
    claudeDir: path.join(dir, "claude"),
    kitRoot: KIT_ROOT,
    nodeVersion: "v26.13.0",
    platform: "linux",
    arch: "x64",
  };
  const answers: Record<string, Answer> = {
    ...AGENT_IDENTITY,
    "git --version": { stdout: "git version 2.53.0\n" },
    "gh --version": { stdout: "gh version 2.106.0\n" },
    "claude --version": { stdout: "2.1.332 (Claude Code)\n" },
    "gh auth status": ghStatus([{ login: AGENT }]),
    "git config --global --get-all": { stdout: "!gh auth git-credential\n" },
    "gh auth setup-git": {},
    "gh api --include user": tokenAnswer("2027-06-01 00:00:00 UTC"),
    "git ls-remote": { stdout: `${MAIN}\trefs/heads/main\n` },
    [`${process.execPath} ${shimFile(options.hostDir)} help`]: {},
    "git init --quiet": {},
    "claude -p": { stdout: MARKER },
    ...namesAnswers("2026-12-02T10:05:00Z"),
  };
  makePlugin(options.claudeDir);
  await printList(options.hostDir);
  assert.equal(await setup({ dryRun: false, agent: AGENT, hostDir: options.hostDir }, io(answers).run, () => {}), EXIT.ok);
  rulesChange(path.join(options.claudeDir, "settings.json"))?.apply();

  const out: string[] = [];
  assert.equal(await doctor(options, io(answers, out)), EXIT.ok, out.join(""));
  const text = out.join("");
  for (const line of ["ok    node", "ok    lint", "ok    sign-in", "ok    token", "ok    plugin", "ok    rules", "ok    host setup", "ok    names", "ok    context", "note  training"]) {
    assert.ok(text.includes(line), `${line}\n${text}`);
  }

  const failing = await doctor(options, io({ ...answers, "gh --version": { code: 1, stderr: "broken" } }, []));
  assert.equal(failing, EXIT.failed);
  const missing: string[] = [];
  const { "claude --version": _claude, ...withoutClaude } = answers;
  assert.equal(await doctor(options, io(withoutClaude, missing)), EXIT.failed);
  assert.match(missing.join(""), /fail  claude: program not found/);

  // A program's or a session's output is quoted as an error is: a tool's, the shim's, the headless session's.
  const dirty = `\u001b[2J\u202Ebroken${"!".repeat(300)}`;
  const shown = `broken${"!".repeat(189)}… (control or invisible characters removed: 5)`;
  const shim = `${process.execPath} ${shimFile(options.hostDir)} help`;
  const quotedOut: string[] = [];
  const dirtyAnswers = { ...answers, "gh --version": { code: 1, stderr: dirty }, [shim]: { code: 1, stderr: dirty }, "claude -p": { stdout: dirty } };
  assert.equal(await doctor({ ...options, forceContext: true }, io(dirtyAnswers, quotedOut)), EXIT.failed);
  const printed = quotedOut.join("");
  for (const line of [`fail  gh: gh --version failed: ${shown}\n`, `fail  host setup: the timers' shim cannot run the plugin's CLI\n        ${shown}\n`, `; it answered: ${shown}\n`]) {
    assert.ok(printed.includes(line), `${line}\n${printed}`);
  }
  assert.doesNotMatch(printed.replaceAll("\n", ""), /\p{Cc}|\p{Default_Ignorable_Code_Point}/u);

  // So is the error that stops the plugin's line: here a folder name holds an invisible character.
  const odd = path.join(dir, "claude\u200B");
  mkdirSync(path.join(odd, "plugins"), { recursive: true });
  writeFileSync(path.join(odd, "plugins", "installed_plugins.json"), "{");
  const pluginOut: string[] = [];
  assert.equal(await doctor({ ...options, claudeDir: odd }, io(answers, pluginOut)), EXIT.failed);
  assert.match(pluginOut.join(""), /\nfail  plugin: .*claude[\\/]plugins[\\/].* \(control or invisible characters removed: 1\)\n/u);
});
