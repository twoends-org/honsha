// What the tests of the works share: works opened and closed on set days, with a host or without one.

import { mustGit } from "../../base/git.ts";
import { commitFile, joinedProject, temporaryFolder } from "../../base/testing.ts";
import type { Lesson } from "../lessons/lessons.ts";
import { workNew } from "./open.ts";

export const PASSES = 'node -e "process.exit(0)"';

/** When the works of the tests are opened and closed: the morning of `TODAY`, on this machine's clock. */
export const NOW = new Date(2026, 11, 6, 9, 0);

/** Two days after `NOW`. */
export const LATER = new Date(2026, 11, 8, 9, 0);

export const FAILS = 'node -e "process.exit(1)"';

export function open(repository: string, slug: string, lane = "quick"): string[] {
  const lines: string[] = [];
  workNew(repository, { slug, lane, now: NOW }, (line) => lines.push(line));
  return lines;
}

export function capture(run: (log: (line: string) => void) => void): string {
  const lines: string[] = [];
  run((line) => lines.push(line));
  return lines.join("\n");
}

/** A repository that has joined, with a host of its own, a bare one, that has its default branch. */
export function hosted(): { repository: string; host: string } {
  const host = temporaryFolder();
  mustGit(host, "init", "--bare", "--initial-branch", "main");
  const repository = joinedProject({ verify: [PASSES], provider: "github" });
  commitFile(repository, ".gitignore", "node_modules/\n");
  mustGit(repository, "remote", "add", "origin", host);
  mustGit(repository, "push", "--quiet", "origin", "main");
  return { repository, host };
}

/** The line of a worktree on no branch that stays since which is the work's is not known: it says of none that it is. */
export const unknown = (name: string, folder: string, reason: string): RegExp =>
  new RegExp(`^left {5}the worktree .*/${folder}, on no branch at the tip of work/${name}: ${reason}$`, "m");

/** What another work brought to the host's default branch once the person merged it: these files, from a clone of theirs. */
export function landOnHost(host: string, files: Record<string, string>): void {
  const person = temporaryFolder();
  mustGit(person, "clone", "--quiet", host, ".");
  for (const [name, content] of Object.entries(files)) commitFile(person, name, content);
  mustGit(person, "push", "--quiet", "origin", "main");
}

/** A lesson of an earlier work, by its symptom. */
export const told = (symptom: string): Lesson => ({
  heading: "2026-12-05, 0000-earlier",
  symptom,
  cause: "A cause.",
  do: "A thing to do.",
});
