// Running pnpm without a shell. On Linux and macOS `pnpm` is an executable. On Windows it is usually a .cmd
// shim, which Node cannot start without a shell, so pnpm's own JavaScript entry is started with this Node.
import { existsSync } from "node:fs";
import path from "node:path";
import { DLX_MAX_AGE_MINUTES } from "./cache.ts";
import { CliError } from "./errors.ts";
import { run, type RunOptions, type RunResult } from "./exec.ts";
import { cacheDir } from "./paths.ts";

interface Invocation {
  file: string;
  /** Arguments that go before pnpm's own arguments. */
  prefix: string[];
}

/** The release age the kit requires of every dependency: 7 days, in minutes as pnpm counts it. */
export const RELEASE_AGE_MINUTES = 10_080;

// The settings the kit's rule set requires in a project's pnpm-workspace.yaml. `dlx` runs from a folder without
// that file, so it gets them on its command line: without them it installs a package published the same day.
const DLX_SETTINGS = [
  `--config.minimumReleaseAge=${RELEASE_AGE_MINUTES}`,
  "--config.minimumReleaseAgeIgnoreMissingTime=false",
  "--config.trustPolicy=no-downgrade",
  `--config.dlx-cache-max-age=${DLX_MAX_AGE_MINUTES}`,
];

export function pnpmInvocation(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): Invocation {
  if (platform !== "win32") return { file: "pnpm", prefix: [] };
  // A copy of Windows' environment keeps the variable's own case.
  const searchPath = env["PATH"] ?? env["Path"] ?? "";
  for (const dir of searchPath.split(path.delimiter).filter((entry) => entry !== "")) {
    const script = path.join(dir, "node_modules", "pnpm", "bin", "pnpm.mjs");
    if (existsSync(path.join(dir, "pnpm.cmd")) && existsSync(script))
      return { file: process.execPath, prefix: [script] };
  }
  throw new CliError("pnpm not found: install it, or put its folder on PATH");
}

export function pnpm(args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  const { file, prefix } = pnpmInvocation(options.env ?? process.env);
  return run(file, [...prefix, ...args], options);
}

/**
 * The arguments of `pnpm dlx` with the kit's settings; --silent hides the install's progress, not a refusal.
 *
 * Its cache is the kit's, not pnpm's default %LOCALAPPDATA%\pnpm-cache on Windows. The Claude desktop app's container
 * writes a session's new files under %LOCALAPPDATA% to its own copy, so an install into an entry made outside the app
 * gets links to a real path where nothing is, which Node cannot follow (MODULE_NOT_FOUND).
 */
export function dlxArgs(args: readonly string[], env: NodeJS.ProcessEnv = process.env): string[] {
  return ["--silent", "dlx", ...DLX_SETTINGS, `--config.cache-dir=${path.join(cacheDir(env), "pnpm")}`, ...args];
}

/** `pnpm dlx` held to the release age and the trust policy: `args` start with the `--package=` pins. */
export function pnpmDlx(args: readonly string[], options: RunOptions = {}): Promise<RunResult> {
  return pnpm(dlxArgs(args), options);
}

/**
 * Files in batches of at most 6,000 chars, for a tool that `pnpm dlx` runs on them: on Windows pnpm starts the tool's
 * .cmd shim through cmd.exe, whose command line holds 8,191 chars with the rest of the arguments.
 */
export function batches(files: readonly string[]): string[][] {
  const all: string[][] = [];
  for (const file of files) {
    const last = all.at(-1);
    if (last !== undefined && [...last, file].join(" ").length <= 6_000) last.push(file);
    else all.push([file]);
  }
  return all;
}
