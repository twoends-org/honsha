// A fake program runner for the host commands' tests: answers by command line, records every call, and never
// starts a real program.
import type { RunOptions, RunResult, Runner } from "../../../src/lib/exec.ts";
import { CliError } from "../../../src/lib/errors.ts";

export type Answer = Partial<RunResult> | ((options: RunOptions | undefined) => Partial<RunResult>);

export interface FakeRunner {
  run: Runner;
  calls: string[];
}

/**
 * `answers` maps a command line ("gh auth status --json hosts") or its start ("claude -p") to the result. A
 * command line with no answer fails as a missing program would, so a test notices an unexpected call.
 */
export function fakeRunner(answers: Record<string, Answer>): FakeRunner {
  const calls: string[] = [];
  const entries = Object.entries(answers).toSorted(([a], [b]) => b.length - a.length);
  const run: Runner = (file, args, options) => {
    const line = [file, ...args].join(" ");
    calls.push(line);
    const answer = entries.find(([key]) => line === key || line.startsWith(`${key} `))?.[1];
    if (answer === undefined) return Promise.reject(new CliError(`program not found: ${line}`));
    const result = typeof answer === "function" ? answer(options) : answer;
    return Promise.resolve({ code: 0, stdout: "", stderr: "", timedOut: false, ...result });
  };
  return { run, calls };
}

export function ghStatus(accounts: { login: string; active?: boolean; state?: string; tokenSource?: string }[]): Partial<RunResult> {
  const entries = accounts.map((account) => ({
    state: account.state ?? "success",
    active: account.active ?? true,
    host: "github.com",
    login: account.login,
    tokenSource: account.tokenSource ?? "keyring",
    gitProtocol: "https",
  }));
  return { stdout: JSON.stringify({ hosts: { "github.com": entries } }) };
}
