// What the tests of the works share: works opened and closed on set days, with a host or without one.

import { mustGit } from "../../base/git.ts";
import { commitFile, publishedProject, temporaryFolder } from "../../base/testing.ts";
import type { Lesson } from "../lessons/lessons.ts";
import { workNew } from "./open.ts";

export const PASSES = 'node -e "process.exit(0)"';

/** The morning of `TODAY`, on this machine's clock. */
export const NOW = new Date(2026, 11, 6, 9, 0);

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

export function hosted(): { repository: string; host: string } {
  const { repository, origin } = publishedProject(
    { verify: [PASSES], provider: "github" },
    { ".gitignore": "node_modules/\n" },
  );
  return { repository, host: origin };
}

export const leftUnknown = (name: string, folder: string, reason: string): RegExp =>
  new RegExp(`^left {5}the worktree .*/${folder}, on no branch at the tip of work/${name}: ${reason}$`, "m");

export function landOnHost(host: string, files: Record<string, string>): void {
  const person = temporaryFolder();
  mustGit(person, "clone", "--quiet", host, ".");
  for (const [name, content] of Object.entries(files)) commitFile(person, name, content);
  mustGit(person, "push", "--quiet", "origin", "main");
}

export const told = (symptom: string): Lesson => ({
  heading: "2026-12-05, 0000-earlier",
  symptom,
  cause: "A cause.",
  do: "A thing to do.",
});
