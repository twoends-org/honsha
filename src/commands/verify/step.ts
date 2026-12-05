// What every verify step receives and returns.
import type { RunOptions, RunResult, Runner } from "../../lib/exec.ts";
import { visibleLine } from "../../lib/invisible.ts";
import type { ProjectConfig } from "../../lib/project.ts";

/** Everything that reaches outside this process: programs, the shell, the network, the clock. Tests replace it. */
export interface Io {
  run: Runner;
  pnpm(args: readonly string[], options?: RunOptions): Promise<RunResult>;
  /** `pnpm dlx` held to the kit's release age and trust policy (lib/pnpm.ts). */
  dlx(args: readonly string[], options?: RunOptions): Promise<RunResult>;
  shell(commandLine: string, options?: RunOptions): Promise<RunResult>;
  fetch(url: string, init?: RequestInit): Promise<Response>;
  now(): Date;
  out(text: string): void;
}

export interface Context {
  /** The repository root. */
  root: string;
  /** The commit the change is compared with: the merge base of HEAD and the base ref. */
  base: string;
  ci: boolean;
  project: ProjectConfig;
  kitRoot: string;
  /** Claude Code's user folder, where the installed plugin is recorded. */
  claudeDir: string;
  /** A folder outside every repository for downloaded tools. */
  cacheDir: string;
  io: Io;
}

export interface StepResult {
  name: string;
  status: "ok" | "failed" | "skipped";
  summary: string;
  details: string[];
}

export function passed(name: string, summary: string, details: string[] = []): StepResult {
  return { name, status: "ok", summary, details };
}

export function failed(name: string, summary: string, details: string[] = []): StepResult {
  return { name, status: "failed", summary, details };
}

export function skipped(name: string, summary: string): StepResult {
  return { name, status: "skipped", summary, details: [] };
}

/**
 * The end of a program's output: enough to see why it failed without flooding the report. Each line stays whole, as a
 * visible line (lib/invisible.ts): a long assertion or stack line still matters, an escape or a control character not.
 */
export function lastLines(result: RunResult, count = 40): string[] {
  const lines = `${result.stdout}\n${result.stderr}`.replace(/\r\n/g, "\n").trimEnd().split("\n");
  return (lines.length > count ? ["...", ...lines.slice(-count)] : lines.filter((line) => line !== "")).map(
    visibleLine,
  );
}
