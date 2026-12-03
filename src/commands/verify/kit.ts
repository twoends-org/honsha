// Whether the kit that runs is behind the kit's main (design §4: verify refuses, and says how to update). The
// kit and its main are found by lib/kit.ts. In CI the workflow checks the kit out at its own commit, so there is
// nothing to compare.
import { compareWithMain, runningKit } from "../../lib/kit.ts";
import { failed, passed, skipped, type Context, type StepResult } from "./step.ts";

export async function checkKit(ctx: Context): Promise<StepResult> {
  if (ctx.ci) return skipped("kit", "not compared in CI: the workflow runs the kit at its own commit");
  const kit = runningKit(ctx.kitRoot, ctx.claudeDir);
  if (!kit) {
    return failed("kit", "cannot tell which commit of the kit runs", [
      `${ctx.kitRoot} is neither a git clone of the kit nor the installed plugin's folder: after a plugin update, /reload-plugins or start a new session`,
    ]);
  }
  const comparison = await compareWithMain(kit, ctx.claudeDir, ctx.io.run);
  if (comparison.status === "unknown") return failed("kit", comparison.summary, comparison.details);
  const main = comparison.main.slice(0, 12);
  if (comparison.status === "current") return passed("kit", `up to date with main ${main}`);
  return failed("kit", `the kit is behind its main ${main}: update it, then run verify again`, [comparison.update]);
}
