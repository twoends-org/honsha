// What the tests share: git kept apart from the host's own configuration, and repositories in temporary folders.

import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function temporaryFolder(): string {
  return mkdtempSync(join(tmpdir(), "honsha-test-"));
}

/** Makes every git that the tests start, directly or through the code under test, ignore the host's configuration. */
export function isolateGit(): void {
  const noConfiguration = join(temporaryFolder(), "gitconfig");
  writeFileSync(noConfiguration, "");
  Object.assign(process.env, {
    GIT_CONFIG_GLOBAL: noConfiguration,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_NAME: "test",
    GIT_AUTHOR_EMAIL: "test@example.invalid",
    GIT_COMMITTER_NAME: "test",
    GIT_COMMITTER_EMAIL: "test@example.invalid",
  });
}

export interface Outcome {
  ok: boolean;
  output: string;
}

/** Runs git and says how it ended, with everything that it printed. */
export function tryGit(folder: string, ...args: string[]): Outcome {
  const result = spawnSync("git", args, { cwd: folder, encoding: "utf8" });
  return { ok: result.status === 0, output: `${result.stdout}${result.stderr}` };
}

/** Runs a git that the test needs to succeed. */
export function mustGit(folder: string, ...args: string[]): string {
  const outcome = tryGit(folder, ...args);
  if (!outcome.ok) throw new Error(`git ${args.join(" ")} failed: ${outcome.output}`);
  return outcome.output.trim();
}

export function temporaryRepository(): string {
  const folder = temporaryFolder();
  mustGit(folder, "init", "--initial-branch", "main");
  return folder;
}

export function commitFile(repository: string, name: string, content: string): void {
  writeFileSync(join(repository, name), content);
  mustGit(repository, "add", name);
  mustGit(repository, "commit", "--message", `add ${name}`);
}
