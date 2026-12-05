// `honsha kit-check`: the kit's own checks (design §4), a step of the kit's `verify` (its honsha.json), so they run
// on the host and in CI alike: the size budgets of the standards and of the code (src/ and scripts/), the code's
// layout and the width of its lines, its runtime (no dependency, programs started without a shell through
// src/lib/exec.ts), each standard's sources, and the hooks' wiring to the CLI. Exit 1 on any fail;
// the code past its budget only warns.
//
// It checks the repository it runs in, not the kit that runs it: a worker's `honsha` is the installed plugin, while
// the change under check is in the worktree. Personal names are `honsha names`'s job (lib/names.ts).
import { existsSync } from "node:fs";
import path from "node:path";
import { parseCommandArgs } from "../lib/command.ts";
import { CliError } from "../lib/errors.ts";
import { isRepo, repoRoot } from "../lib/git.ts";
import { pnpmDlx } from "../lib/pnpm.ts";
import { exitCode, formatCheck, guarded, type Check } from "./doctor/checklist.ts";
import { checkCode, checkHooks, checkLayout, checkRuntime, checkStandards, kitFiles } from "./kit-check/checks.ts";

export const summary = "The kit's own checks: size budgets, layout, line width, runtime, sources and hook wiring.";

export async function run(args: string[]): Promise<number> {
  parseCommandArgs({ args, options: {} }, "usage: honsha kit-check");
  if (!isRepo(process.cwd())) throw new CliError("kit-check runs in the kit's git repository");
  return await kitCheck(repoRoot(process.cwd()), (text) => process.stdout.write(text));
}

/** Whether the repository at `root` is the kit. */
export function isKit(root: string): boolean {
  return [".claude-plugin/plugin.json", "standards/core.md"].every((file) => existsSync(path.join(root, file)));
}

/** The kit's checks of `root`; `dlx` runs Prettier (lib/pnpm.ts). */
export async function kitCheck(root: string, out: (text: string) => void, dlx = pnpmDlx): Promise<number> {
  if (!isKit(root)) throw new CliError(`${root} is not the kit: kit-check runs in the kit's repository`);
  out(`honsha kit-check: ${root}\n`);
  const files = kitFiles(root);
  const checks: Check[] = [
    ...checkStandards(root, files),
    ...checkCode(root, files),
    ...checkRuntime(root, files),
    await guarded("layout", () => checkLayout(root, files, dlx)),
    await guarded("hooks", () => checkHooks(root, files)),
  ];
  for (const item of checks) out(formatCheck(item));
  return exitCode(checks);
}
