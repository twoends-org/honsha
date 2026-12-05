// `honsha doctor [--context]`: a short checklist of this host (design §4, §13, §16). Exit 1 when any line fails.
//
// Tools, and that the pinned lint runs here; the agent's sign-in, git's commit identity, the token's scopes and
// expiry, the installed plugin against the kit's main, the kit's rules in Claude Code's user settings, host setup's
// steps, whether the kit's CI names list holds this host's, and once a day (or with --context) a headless session that
// must receive the context. The hub runs it at start and daily.
import path from "node:path";
import { parseCommandArgs } from "../lib/command.ts";
import { run as runProgram } from "../lib/exec.ts";
import { installedPlugin, kitRepo, type InstalledPlugin } from "../lib/kit.ts";
import { claudeDir, hostDir, KIT_ROOT } from "../lib/paths.ts";
import { pnpm, pnpmDlx } from "../lib/pnpm.ts";
import { exitCode, formatCheck, guarded, type Check } from "./doctor/checklist.ts";
import {
  checkBetterleaks,
  checkHostSetup,
  checkLint,
  checkNames,
  checkNode,
  checkPlugin,
  checkRules,
  checkSignIn,
  checkToken,
  checkTool,
  TRAINING_NOTE,
  type DoctorIo,
} from "./doctor/checks.ts";
import { checkContext } from "./doctor/context-probe.ts";
import { knownAgent } from "./host.ts";

export const summary =
  "Checks this host: tools, sign-ins, git's commit identity, token scopes and expiry, plugin version, the kit's rules, " +
  "the CI names list; daily, that the context arrives.";

export interface DoctorOptions {
  /** Run the headless context check even when it passed less than a day ago. */
  forceContext: boolean;
  hostDir: string;
  /** Claude Code's user folder: its settings and the installed plugins. */
  claudeDir: string;
  /** The kit that runs, whose pinned lint is tried. */
  kitRoot: string;
  nodeVersion: string;
  platform: string;
  arch: string;
}

// Each answers `--version`.
const TOOLS = ["git", "gh", "claude"];

export async function run(args: string[]): Promise<number> {
  const { values } = parseCommandArgs(
    { args, options: { context: { type: "boolean" } } },
    "usage: honsha doctor [--context]",
  );
  const options: DoctorOptions = {
    forceContext: values.context ?? false,
    hostDir: hostDir(),
    claudeDir: claudeDir(),
    kitRoot: KIT_ROOT,
    nodeVersion: process.version,
    platform: process.platform,
    arch: process.arch,
  };
  const io: DoctorIo = {
    run: runProgram,
    pnpm,
    dlx: pnpmDlx,
    now: () => new Date(),
    out: (text) => process.stdout.write(text),
  };
  return await doctor(options, io);
}

export async function doctor(options: DoctorOptions, io: DoctorIo): Promise<number> {
  const checks: Check[] = [];
  const add = (item: Check): void => {
    checks.push(item);
    io.out(formatCheck(item));
  };
  io.out(`honsha doctor: ${options.platform}-${options.arch}\n`);
  add(checkNode(options.nodeVersion));
  for (const name of TOOLS)
    add(await guarded(name, () => checkTool(name, io.run(name, ["--version"], { timeoutMs: 60_000 }))));
  add(await guarded("pnpm", () => checkTool("pnpm", io.pnpm(["--version"], { timeoutMs: 60_000 }))));
  add(checkBetterleaks(options.platform, options.arch));
  add(await guarded("lint", () => checkLint(io, options.kitRoot)));
  add(await guarded("sign-in", () => checkSignIn(io.run, knownAgent(options.hostDir))));
  add(await guarded("token", () => checkToken(io.run, io.now())));
  let plugin: InstalledPlugin | undefined;
  add(
    await guarded("plugin", () => {
      plugin = installedPlugin(options.claudeDir);
      return checkPlugin(io.run, options.claudeDir, plugin);
    }),
  );
  add(await guarded("rules", () => checkRules(path.join(options.claudeDir, "settings.json"))));
  add(await guarded("host setup", () => checkHostSetup(io.run, options.hostDir, plugin !== undefined)));
  add(await guarded("names", () => checkNames(io.run, options.hostDir, plugin && kitRepo(options.claudeDir, plugin))));
  add(await guarded("context", () => checkContext(io, plugin, options.hostDir, options.forceContext)));
  add(TRAINING_NOTE);
  return exitCode(checks);
}
