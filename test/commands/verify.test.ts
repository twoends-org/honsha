import assert from "node:assert/strict";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, type TestContext } from "node:test";
import { fullSizeItem } from "../../src/commands/start.ts";
import { run as runCommand, verify } from "../../src/commands/verify.ts";
import { BETTERLEAKS } from "../../src/commands/verify/secrets.ts";
import { lastLines, type Io } from "../../src/commands/verify/step.ts";
import { BUDGET } from "../../src/lib/budgets.ts";
import { repoContext } from "../../src/lib/context.ts";
import { EXIT } from "../../src/lib/errors.ts";
import { run, runShell, type RunResult } from "../../src/lib/exec.ts";
import { repoRoot } from "../../src/lib/git.ts";
import { stampIsCurrent, writeWorkItem, type WorkItem } from "../../src/lib/state.ts";
import { makeRepo, makeTempDir, type TestRepo } from "../helpers/repo.ts";
import { daysAgo, fakeIo, KIT_URL, lockfile, makeKitFiles, registry, result, type Call, type FakeIo } from "./verify/fixtures.ts";

interface Setup {
  repo: TestRepo;
  kit: string;
  claudeDir: string;
  cacheDir: string;
  io: FakeIo;
}

const PASS = 'node -e "process.exit(0)"';

/**
 * A kit clone whose main is its HEAD, a cached Betterleaks that finds nothing, and a project on a work branch
 * that adds one TypeScript file. Programs other than those two, and gh when `gh` answers for it, run for real.
 */
function setup(
  t: TestContext,
  options: { verify?: Record<string, string>; io?: Partial<Io>; main?: string; gh?: (args: readonly string[]) => RunResult } = {},
): Setup {
  const kitRepo = makeRepo(t, { "README.md": "kit\n" });
  makeKitFiles(kitRepo.dir);
  kitRepo.commit({}, "kit files");
  kitRepo.git("remote", "add", "origin", KIT_URL);
  const main = options.main ?? kitRepo.git("rev-parse", "HEAD").trim();

  const cacheDir = makeTempDir(t);
  const binaryDir = path.join(cacheDir, `betterleaks-${BETTERLEAKS.version}`);
  mkdirSync(binaryDir, { recursive: true });
  const binary = path.join(binaryDir, process.platform === "win32" ? "betterleaks.exe" : "betterleaks");
  writeFileSync(binary, "");

  const repo = makeRepo(t, {
    "honsha.json": JSON.stringify({ stacks: ["typescript"], verify: options.verify ?? { check: PASS } }),
    "tsconfig.json": '{ "compilerOptions": { "strict": true } }\n',
    "pnpm-workspace.yaml": "minimumReleaseAge: 10080\n",
    "docs/decisions.md": "# Decisions\n\n- 2026-12-02: One decision.\n",
    "pnpm-lock.yaml": lockfile(["kept@1.0.0"]),
  });
  repo.git("remote", "add", "origin", "https://github.com/acme/app.git");
  repo.git("checkout", "--quiet", "-b", "work");
  repo.commit({ "src/a.ts": "export const a = 1;\n" });

  const io = fakeIo({
    run: async (file, args, runOptions) => {
      if (file === "git" && args[0] === "ls-remote") return result(0, `${main}\trefs/heads/main\n`);
      if (file === binary) return result(0);
      if (file === "gh" && options.gh) return options.gh(args);
      return await run(file, args, runOptions);
    },
    shell: runShell,
    ...options.io,
  });
  return { repo, kit: kitRepo.dir, claudeDir: makeTempDir(t), cacheDir, io };
}

function verifyIn(s: Setup, ci = false): Promise<number> {
  return verify({ cwd: s.repo.dir, ci, kitRoot: s.kit, claudeDir: s.claudeDir, cacheDir: s.cacheDir }, s.io);
}

/** The arguments of each pnpm call of this kind: "pnpm" for its own commands, "dlx" for the tools it runs. */
function calls(io: FakeIo, kind: Call["kind"]): string[][] {
  return io.calls.filter((call) => call.kind === kind).map((call) => [...call.args]);
}

test("a passing verify on a clean tree lints the changed files and writes the stamp", async (t) => {
  const s = setup(t);
  assert.equal(await verifyIn(s), EXIT.ok, s.io.output());
  assert.match(s.io.output(), /verify passed; stamp written/);
  assert.equal(stampIsCurrent(s.repo.dir, "verify"), true);
  const [lint] = calls(s.io, "dlx");
  assert.match(lint?.[0] ?? "", /^--package=/);
  assert.equal(lint?.at(-1), path.join(repoRoot(s.repo.dir), "src", "a.ts"));
  for (const step of ["kit", "configs", "deps", "secrets", "decisions", "lint", "check"]) {
    assert.match(s.io.output(), new RegExp(`^  ok +${step} `, "m"), step);
  }
  assert.match(s.io.output(), /^ {2}ok +decisions +of 10000 chars each, the session context's strings take \d+ \(core\) and \d+ \(the decision log, a full-size item\)$/m);
});

test("a failing project command fails verify and leaves no stamp", async (t) => {
  const s = setup(t, { verify: { types: PASS, test: 'node -e "console.log(\'1 failing\'); process.exit(3)"' } });
  assert.equal(await verifyIn(s), EXIT.failed);
  assert.match(s.io.output(), /FAILED +test +node .* exited 3\n +1 failing/);
  assert.match(s.io.output(), /verify failed: test\n$/);
  assert.equal(stampIsCurrent(s.repo.dir, "verify"), false);
});

test("a failing program's lines reach the report whole, without escapes, control or invisible characters", () => {
  const long = `AssertionError: ${"x".repeat(500)}`;
  const output = { code: 1, stdout: `\u001b[31mnot ok 1\u001b[0m - adds​\n${long}\n`, stderr: "\tat a.ts:1\u0007\r\n", timedOut: false };
  const removed = (n: number) => `(control or invisible characters removed: ${n})`;
  assert.deepEqual(lastLines(output), [`not ok 1 - adds ${removed(10)}`, long, ` at a.ts:1 ${removed(1)}`]);
});

test("a kit behind its main refuses before any other check", async (t) => {
  const s = setup(t, { main: "f".repeat(40) });
  assert.equal(await verifyIn(s), EXIT.failed);
  assert.match(s.io.output(), /FAILED +kit +the kit is behind its main ffffffffffff/);
  assert.doesNotMatch(s.io.output(), /configs/);
  assert.equal(calls(s.io, "pnpm").length + calls(s.io, "dlx").length, 0);
});

test("in CI the kit is not compared, dependencies are installed before lint, and no stamp is written", async (t) => {
  const s = setup(t);
  assert.equal(await verifyIn(s, true), EXIT.ok, s.io.output());
  assert.match(s.io.output(), /skipped kit/);
  assert.deepEqual(calls(s.io, "pnpm"), [["install", "--frozen-lockfile"]]);
  const kinds = s.io.calls.map((call) => call.kind);
  assert.ok(kinds.indexOf("pnpm") < kinds.indexOf("dlx"), "install, then lint");
  assert.match(s.io.output(), /verify passed\n$/);
  assert.equal(stampIsCurrent(s.repo.dir, "verify"), false);
});

test("a refused dependency stops lint, install and the project's commands", async (t) => {
  const s = setup(t, { io: { fetch: registry({ fresh: { "0.1.0": daysAgo(1) } }) } });
  s.repo.commit({ "pnpm-lock.yaml": lockfile(["kept@1.0.0", "fresh@0.1.0"]) });
  assert.equal(await verifyIn(s, true), EXIT.failed);
  assert.match(s.io.output(), /fresh@0.1.0 was published 1 day\(s\) ago/);
  assert.match(s.io.output(), /skipped rest +lint and the project's commands not run/);
  assert.equal(calls(s.io, "pnpm").length + calls(s.io, "dlx").length, 0);
  assert.equal(s.io.calls.filter((call) => call.kind === "shell").length, 0);
});

test("uncommitted changes pass without a stamp", async (t) => {
  const s = setup(t);
  s.repo.write({ "src/b.ts": "export const b = 2;\n" });
  assert.equal(await verifyIn(s), EXIT.ok);
  assert.match(s.io.output(), /no stamp: the working tree has uncommitted changes/);
  assert.equal(calls(s.io, "dlx")[0]?.includes(path.join(repoRoot(s.repo.dir), "src", "b.ts")), true, "lint sees what is on disk");
});

test("a decision log that fits beside the current, short item but not beside a full-size one fails", async (t) => {
  const s = setup(t);
  const item: WorkItem = {
    repo: "acme/app",
    number: 7,
    title: "An item",
    url: "https://github.com/acme/app/issues/7",
    author: "owner-a",
    approval: "wrote",
    intent: "A short intent.",
    branch: "work",
    startedAt: "2026-12-02T00:00:00Z",
  };
  writeWorkItem(s.repo.dir, item);
  const size = (log: string, beside: WorkItem): number => repoContext({ decisions: { text: log }, item: beside }, Number.POSITIVE_INFINITY).length;
  const head = "# Decisions\n\n- 2026-12-02: A";
  const log = head + "x".repeat(BUDGET.contextChars - size(head, item));
  assert.equal(size(log, item), BUDGET.contextChars, "the log fits beside the current item");
  assert.ok(size(log, fullSizeItem("acme/app")) > BUDGET.contextChars);

  s.repo.commit({ "docs/decisions.md": `${log}\n` });
  assert.equal(await verifyIn(s), EXIT.failed);
  assert.match(s.io.output(), /FAILED +decisions +of 10000 chars each, the session context's strings take \d+ \(core\) and 1\d{4} \(the decision log, a full-size item\)\n +docs\/decisions\.md is \d+ chars over\n +the change that grows core or the decision log makes room/);
});

// Spelled in two parts, so that this file adds no marker of its own.
const MARK = ["TO", "DO"].join("");

test("an added to-do marker must name an existing issue of the repository; on CI only its form is checked", async (t) => {
  const answers: Record<string, RunResult> = {
    "repos/acme/app/issues/5": result(0, "true\n"),
    "repos/acme/app/issues/6": result(0, "false\n"),
    "repos/acme/app/issues/7": result(1, "", "gh: Not Found (HTTP 404)"),
  };
  const s = setup(t, { gh: (args) => answers[args[1] ?? ""] ?? result(1, "", "unexpected call") });
  s.repo.commit({
    "src/b.ts": `// ${MARK}(#5): an issue.\n// ${MARK}(#6): a PR.\nexport const b = 1; // ${MARK}(#7) and ${MARK}(#5) again\n// ${MARK}: nothing.\n// ${MARK}S and not${MARK} are other words.\n`,
    "docs/notes.md": `A ${MARK} in a document.\n`,
  });
  assert.equal(await verifyIn(s), EXIT.failed);
  const lines = [
    "  FAILED  todos     added markers that name no existing issue: name one, or make it a follow-up in the PR",
    `            src/b.ts:4: names no issue, as ${MARK}(#123)`,
    "            src/b.ts:2: #6 of acme/app is a pull request",
    "            src/b.ts:3: #7 of acme/app not found: gh: Not Found (HTTP 404)",
  ];
  assert.ok(s.io.output().includes(lines.join("\n")), s.io.output());
  assert.deepEqual(calls(s.io, "run").filter(([api]) => api === "api").length, 3, "each issue is looked up once");

  const ci = setup(t, { gh: () => result(1, "", "no gh in CI") });
  ci.repo.commit({ "src/b.ts": `// ${MARK}(#5): an issue.\n// ${MARK}: nothing.\n` });
  assert.equal(await verifyIn(ci, true), EXIT.failed);
  assert.match(ci.io.output(), /FAILED +todos +added markers that name no existing issue[^\n]*\n +src\/b\.ts:2: names no issue/);
  assert.doesNotMatch(ci.io.output(), /src\/b\.ts:1/);
});

test("core that no longer fits its string of the context fails, beside a log that fits", async (t) => {
  const s = setup(t);
  writeFileSync(path.join(s.kit, "standards", "core.md"), `# Core rules\n\n- ${"c".repeat(BUDGET.contextChars)}\n\n## Sources\n\n- https://example.org\n`);
  assert.equal(await verifyIn(s), EXIT.failed);
  assert.match(s.io.output(), /FAILED +decisions +of 10000 chars each, the session context's strings take 1\d{4} \(core\) and \d+ \(the decision log, a full-size item\)\n +core is \d+ chars over\n/);
  assert.doesNotMatch(s.io.output(), /docs\/decisions\.md is \d+ chars over/);
});

test("the full-size item is an issue of the GitHub repository that origin names; another origin fails the check", async (t) => {
  const s = setup(t);
  s.repo.git("remote", "set-url", "origin", "https://example.org/acme/app.git");
  assert.equal(await verifyIn(s), EXIT.failed);
  assert.match(s.io.output(), /FAILED +decisions +could not run\n +origin is not a github\.com repository/);

  const noLog = setup(t);
  noLog.repo.git("remote", "remove", "origin");
  noLog.repo.git("rm", "--quiet", "docs/decisions.md");
  noLog.repo.commit({}, "no decision log");
  assert.equal(await verifyIn(noLog), EXIT.ok, noLog.io.output());
  assert.match(noLog.io.output(), /^ {2}ok +decisions +of 10000 chars each, the session context's strings take \d+ \(core\) and the item alone \(no docs\/decisions\.md\)$/m);
});

test("a decision log behind a link fails, unread", async (t) => {
  const s = setup(t);
  const outside = makeTempDir(t);
  writeFileSync(path.join(outside, "decisions.md"), "HOST-FILE\n");
  rmSync(path.join(s.repo.dir, "docs"), { recursive: true });
  symlinkSync(outside, path.join(s.repo.dir, "docs"), "junction");
  assert.equal(await verifyIn(s), EXIT.failed);
  assert.match(s.io.output(), /FAILED +decisions +docs is a link\n +docs\/decisions\.md must be a regular file in the repository: a link/);
  assert.doesNotMatch(s.io.output(), /HOST-FILE/);
});

test("a repository without honsha.json, or an unknown option, is refused", async (t) => {
  const repo = makeRepo(t);
  await assert.rejects(verify({ cwd: repo.dir, ci: false }, fakeIo()), /has no honsha.json/);
  await assert.rejects(runCommand(["--nope"]), (error: Error & { code?: number }) => error.code === EXIT.usage);
});
