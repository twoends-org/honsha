// How the tests of any module fill in a work and close it.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { markChecked } from "./checked.ts";
import { passGates } from "../../base/gates.ts";
import { mustGit } from "../../base/git.ts";
import { projectAt } from "../../base/project.ts";
import { workClose } from "./close.ts";
import { currentWork } from "./current.ts";
import { askedOf } from "./keeper.ts";
import { isClosed } from "./work-file.ts";

/** `honsha work close`, on the commit that the repository is on as if a check had passed there, by what its gates prove. */
export const closeOnYes: typeof workClose = (repository, now, log) => {
  const project = projectAt(repository);
  const work = currentWork(project.root);
  if (!isClosed(work.text)) {
    const { proves } = passGates(project, askedOf(project, log).change, "end", "the work cannot be closed yet", log);
    markChecked(repository, mustGit(repository, "rev-parse", "HEAD"), proves);
  }
  workClose(repository, now, log);
};

/** Writes in a work's file, as the template gave it, all that a session and a person write, and commits everything. */
export function fillWork(repository: string, name: string): void {
  const file = join(repository, "docs", "work", `${name}.md`);
  const text = readFileSync(file, "utf8")
    .replace("<what the person asked, whole, in the language of the project's documents>", "Do it.")
    .replace("- <what the work changes>", "- one file")
    .replace("- <what it leaves alone, though a reader could expect otherwise>", "- the rest")
    .replace(/^1\. <.*>$/m, "1. It is done.")
    .replace(/^<standard: .*>$/m, "One step.")
    .replace(/^Writes: <.*>$/m, "Writes: src.txt")
    .replace(/^Approved: <.*>$/m, 'Approved: "ok" (2026-12-06)')
    .replace(/^<what is true now.*>$/m, "It is done.")
    .replace(/^<what departed.*>$/m, "none")
    .replace(/^<what is not done.*>$/m, "nothing");
  writeFileSync(file, text);
  mustGit(repository, "add", "--all");
  mustGit(repository, "commit", "--message", "docs(work): fill the work's file in");
}
