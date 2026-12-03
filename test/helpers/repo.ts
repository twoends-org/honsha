// Temporary git repositories for tests. Each one is removed when the test that made it ends.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { TestContext } from "node:test";
import { runOk } from "../../src/lib/exec.ts";

export interface TestRepo {
  dir: string;
  git(...args: string[]): string;
  /** Writes the files (POSIX paths relative to the repository) and commits them. */
  commit(files: Record<string, string>, message?: string): void;
  write(files: Record<string, string>): void;
}

export function makeTempDir(t: TestContext): string {
  const dir = mkdtempSync(path.join(tmpdir(), "honsha-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

export function makeRepo(t: TestContext, files: Record<string, string> = { "README.md": "test\n" }): TestRepo {
  const dir = makeTempDir(t);
  const git = (...args: string[]): string => runOk("git", args, { cwd: dir });
  git("init", "--quiet", "--initial-branch=main");
  git("config", "user.email", "test@example.invalid");
  git("config", "user.name", "Test");
  git("config", "commit.gpgsign", "false");
  git("config", "core.autocrlf", "false");
  const write = (more: Record<string, string>): void => {
    for (const [file, content] of Object.entries(more)) {
      const full = path.join(dir, ...file.split("/"));
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, content, "utf8");
    }
  };
  const commit = (more: Record<string, string>, message = "change"): void => {
    write(more);
    git("add", "--all");
    git("commit", "--quiet", "--message", message);
  };
  commit(files, "initial");
  return { dir, git, commit, write };
}
