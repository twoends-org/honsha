// Lint on the changed files with the kit's rule set for each of the project's stacks, applied at run time: the
// tool runs through a pinned `pnpm dlx` that also holds its transitive dependencies to the kit's release age and
// trust policy (lib/pnpm.ts).
//
// It runs from an empty folder, on absolute paths: a linter looks for helper binaries (such as oxlint's type-aware
// backend) in node_modules/.bin of its working folder first, where a project could replace the pinned one and
// silence the rules. The files go in batches that Windows' command line takes (lib/pnpm.ts).
import path from "node:path";
import { classify, loadAreaMap } from "../../lib/areas.ts";
import type { RunResult } from "../../lib/exec.ts";
import { withTempDir } from "../../lib/paths.ts";
import { batches } from "../../lib/pnpm.ts";
import type { LintSpec, Ruleset } from "./ruleset.ts";
import { failed, lastLines, passed, type Context, type StepResult } from "./step.ts";

export async function runLint(ctx: Context, rulesets: Ruleset[], changed: string[]): Promise<StepResult> {
  const byStack = classify(changed, loadAreaMap(path.join(ctx.kitRoot, "standards", "areas.json")), ctx.project).stacks;
  const details: string[] = [];
  let ok = true;
  await withTempDir("honsha-lint-", async (cwd) => {
    for (const { stack, lint } of rulesets) {
      if (!lint) continue;
      // Never without files: a linter given none checks its whole working folder.
      const files = (byStack.get(stack) ?? []).map((file) => path.join(ctx.root, file));
      if (files.length === 0) {
        details.push(`${stack}: no changed files`);
        continue;
      }
      const failing: RunResult[] = [];
      for (const batch of batches(files)) {
        const result = await ctx.io.dlx(lintArgs(lint, batch), { cwd, timeoutMs: 600_000 });
        if (result.code !== 0) failing.push(result);
      }
      ok &&= failing.length === 0;
      details.push(
        ...(failing.length === 0
          ? [`${stack}: ${files.length} file(s) clean`]
          : failing.flatMap((result) => [`${stack}: ${lint.bin} exited ${result.code}`, ...lastLines(result, 60)])),
      );
    }
  });
  if (details.length === 0) return passed("lint", "no rule set with lint for these stacks");
  return ok ? passed("lint", details.join("; ")) : failed("lint", "lint found problems", details);
}

/**
 * The arguments of `pnpm dlx` (lib/pnpm.ts) for the pinned lint: packages, tool, its arguments with the config and
 * files.
 */
export function lintArgs(spec: LintSpec, files: string[]): string[] {
  const args = spec.args.flatMap((arg) => (arg === "{files}" ? files : [arg.replaceAll("{config}", spec.config)]));
  return [...spec.packages.map((name) => `--package=${name}`), spec.bin, ...args];
}
