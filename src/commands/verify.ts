// `honsha verify [--ci] [--base <ref>]`: the project's checks, identically on the host and in CI (design §4, §6).
//
// In order: the kit is not behind its main (host only; a stale kit makes every other answer wrong, so it stops
// here); the settings the kit's rule sets require; the dependency diff; the secret scan of the change's commits;
// each added to-do marker names an existing issue; core and the decision log, each within its string of the context;
// what the session loaded that changed since (host only); then, only when the dependency check passed, the install
// (CI only), lint on the changed files and the project's own verify commands. A pass with a clean working tree is
// stamped.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { BUDGET } from "../lib/budgets.ts";
import { kitContext, readDecisions, repoContext } from "../lib/context.ts";
import { parseCommandArgs } from "../lib/command.ts";
import { CliError, EXIT } from "../lib/errors.ts";
import { run as runProgram, runShell, type RunResult } from "../lib/exec.ts";
import { originRepo } from "../lib/gh.ts";
import { changedFiles, isClean, isRepo, mergeBase, repoRoot, stampKey } from "../lib/git.ts";
import { loadedCopy } from "../lib/kit.ts";
import { cacheDir, claudeDir, KIT_ROOT } from "../lib/paths.ts";
import { pnpm, pnpmDlx } from "../lib/pnpm.ts";
import { loadProjectConfig } from "../lib/project.ts";
import { parseStandard } from "../lib/standards.ts";
import { writeStamp, type VerifyDetail } from "../lib/state.ts";
import { fullSizeItem } from "./start.ts";
import { checkDependencies } from "./verify/deps.ts";
import { checkKit } from "./verify/kit.ts";
import { checkLoaded } from "./verify/loaded.ts";
import { runLint } from "./verify/lint.ts";
import { checkConfigs, loadRuleset } from "./verify/ruleset.ts";
import { scanSecrets } from "./verify/secrets.ts";
import { checkTodos } from "./verify/todos.ts";
import { failed, lastLines, passed, skipped, type Context, type Io, type StepResult } from "./verify/step.ts";

export const summary = "Runs the project's checks, the same on the host and in CI (--ci); stamps a clean pass.";

const LINKED_DECISIONS =
  "docs/decisions.md must be a regular file in the repository: " +
  "a link could bring any file of the host into every session's context";

interface VerifyOptions {
  cwd: string;
  ci: boolean;
  /** The ref to compare with; the default branch when absent. */
  base?: string | undefined;
  kitRoot?: string;
  claudeDir?: string;
  cacheDir?: string;
  /** The plugin copy the session loaded, when it handed this command over (lib/kit.ts). */
  loaded?: string | undefined;
}

export async function run(args: string[]): Promise<number> {
  const { values } = parseCommandArgs(
    { args, options: { ci: { type: "boolean" }, base: { type: "string" } } },
    "usage: honsha verify [--ci] [--base <ref>]",
  );
  const io: Io = {
    run: runProgram,
    pnpm,
    dlx: pnpmDlx,
    shell: runShell,
    fetch,
    now: () => new Date(),
    out: (text) => process.stdout.write(text),
  };
  return await verify({ cwd: process.cwd(), ci: values.ci ?? false, base: values.base, loaded: loadedCopy }, io);
}

export async function verify(options: VerifyOptions, io: Io): Promise<number> {
  const ctx = makeContext(options, io);
  const results: StepResult[] = [];
  /** Runs a step and prints it; a step that cannot run (no network, a download that fails its hash) fails itself. */
  const step = async (name: string, action: () => StepResult | Promise<StepResult>): Promise<boolean> => {
    let result: StepResult;
    try {
      result = await action();
    } catch (error) {
      if (!(error instanceof CliError)) throw error;
      result = failed(name, "could not run", [error.message]);
    }
    results.push(result);
    io.out(formatStep(result));
    return result.status !== "failed";
  };
  io.out(`honsha verify${ctx.ci ? " --ci" : ""}: ${ctx.root}, compared with ${ctx.base.slice(0, 12)}\n`);

  if (await step("kit", () => checkKit(ctx))) {
    const rulesets = ctx.project.stacks.flatMap((stack) => loadRuleset(ctx.kitRoot, stack) ?? []);
    await step("configs", () => checkConfigs(ctx.root, rulesets));
    const depsPassed = await step("deps", () => checkDependencies(ctx));
    await step("secrets", () => scanSecrets(ctx));
    await step("todos", () => checkTodos(ctx));
    await step("decisions", () => checkContextBudget(ctx));
    if (!ctx.ci) await step("context", () => checkLoaded(ctx, options.loaded));
    if (!depsPassed) {
      await step("rest", () => skipped("rest", "lint and the project's commands not run: the dependency check failed"));
    } else if (!ctx.ci || (await step("install", () => installDependencies(ctx)))) {
      const changed = changedFiles(ctx.root, ctx.base, { workingTree: true }).filter((file) => file.status !== "D");
      await step("lint", () =>
        runLint(
          ctx,
          rulesets,
          changed.map((file) => file.path),
        ),
      );
      // The project's own commands, from its reviewed honsha.json.
      for (const [name, commandLine] of Object.entries(ctx.project.verify)) {
        await step(name, async () => ran(name, commandLine, await io.shell(commandLine, { cwd: ctx.root })));
      }
    }
  }
  return finish(ctx, results);
}

function makeContext(options: VerifyOptions, io: Io): Context {
  if (!isRepo(options.cwd)) throw new CliError("verify runs inside a git repository");
  const root = repoRoot(options.cwd);
  const project = loadProjectConfig(root);
  if (!project) throw new CliError(`${root} has no honsha.json: the project has not joined yet`);
  // A push that creates a branch reports an all-zero "before" commit: there is no base to compare with then.
  const given = options.base?.replace(/^0+$/, "");
  return {
    root,
    base: mergeBase(root, given === "" ? undefined : given),
    ci: options.ci,
    project,
    kitRoot: options.kitRoot ?? KIT_ROOT,
    claudeDir: options.claudeDir ?? claudeDir(),
    cacheDir: options.cacheDir ?? cacheDir(),
    io,
  };
}

/**
 * In CI nothing is installed yet. It happens after the dependency check, so a package it refuses never reaches the
 * runner.
 */
async function installDependencies(ctx: Context): Promise<StepResult> {
  if (!existsSync(path.join(ctx.root, "pnpm-lock.yaml"))) return passed("install", "no pnpm-lock.yaml");
  return ran(
    "install",
    "pnpm install --frozen-lockfile",
    await ctx.io.pnpm(["install", "--frozen-lockfile"], { cwd: ctx.root, timeoutMs: 900_000 }),
  );
}

/**
 * Claude Code caps each SessionStart string on its own (design §8): the kit's holds core, the repository's its
 * decision log and the open work item. Each is measured on the text `context` itself builds, the repository's with the
 * largest item `start` writes whatever the current item is: the change that grows core or the log is the one that
 * fails, and it makes room.
 */
function checkContextBudget(ctx: Context): StepResult {
  const decisions = readDecisions(ctx.root);
  if (decisions !== undefined && "refused" in decisions)
    return failed("decisions", decisions.refused, [LINKED_DECISIONS]);
  const core = parseStandard(readFileSync(path.join(ctx.kitRoot, "standards", "core.md"), "utf8")).body;
  const kit = kitContext(core, Number.POSITIVE_INFINITY).length;
  // Without a log the repository's string is the item alone, which always fits.
  const repo =
    decisions === undefined
      ? undefined
      : repoContext({ decisions, item: fullSizeItem(originRepo(ctx.root)) }, Number.POSITIVE_INFINITY).length;
  const measured =
    `of ${BUDGET.contextChars} chars each, the session context's strings take ${kit} (core) and ` +
    (repo === undefined ? "the item alone (no docs/decisions.md)" : `${repo} (the decision log, a full-size item)`);
  const over = [
    kit > BUDGET.contextChars ? `core is ${kit - BUDGET.contextChars} chars over` : undefined,
    repo !== undefined && repo > BUDGET.contextChars
      ? `docs/decisions.md is ${repo - BUDGET.contextChars} chars over`
      : undefined,
  ].filter((line) => line !== undefined);
  if (over.length === 0) return passed("decisions", measured);
  return failed("decisions", measured, [
    ...over,
    "the change that grows core or the decision log makes room: it merges lines, or retires those a standard " +
      "states, a check enforces or the code states where it acts",
  ]);
}

function ran(name: string, commandLine: string, result: RunResult): StepResult {
  return result.code === 0
    ? passed(name, commandLine)
    : failed(name, `${commandLine} exited ${result.code}`, lastLines(result));
}

function finish(ctx: Context, results: StepResult[]): number {
  const failures = results.filter((result) => result.status === "failed").map((result) => result.name);
  if (failures.length > 0) {
    ctx.io.out(`verify failed: ${failures.join(", ")}\n`);
    return EXIT.failed;
  }
  if (ctx.ci) {
    ctx.io.out("verify passed\n");
  } else if (isClean(ctx.root)) {
    const detail: VerifyDetail = {
      steps: results.map((result) => ({ name: result.name, ok: true, summary: result.summary })),
    };
    writeStamp(ctx.root, {
      kind: "verify",
      key: stampKey(ctx.root, ctx.base),
      at: ctx.io.now().toISOString(),
      ok: true,
      detail,
    });
    ctx.io.out("verify passed; stamp written\n");
  } else {
    ctx.io.out("verify passed; no stamp: the working tree has uncommitted changes\n");
  }
  return EXIT.ok;
}

function formatStep(result: StepResult): string {
  const label = result.status === "failed" ? "FAILED" : result.status;
  return `${[
    `  ${label.padEnd(8)}${result.name.padEnd(10)}${result.summary}`,
    ...result.details.map((detail) => `            ${detail}`),
  ].join("\n")}\n`;
}
