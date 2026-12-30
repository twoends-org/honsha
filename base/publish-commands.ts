// Runs the commands of `publish`, which bring what the default branch holds to where it is used: after `honsha publish`,
// or once the person merged a work.

import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { runInShell } from "./commands.ts";
import { type Log, stateFolder } from "./project.ts";
import { asCode } from "./text.ts";

/** Null where each did its part; else it stops at the first that did not, and gives why, with the end of what it printed. */
export function runPublishCommands(folder: string, commands: string[], log: Log): string | null {
  const kept = stateFolder(folder);
  mkdirSync(kept, { recursive: true });
  const logFile = join(kept, "publish.log");
  rmSync(logFile, { force: true });
  for (const command of commands) {
    const ended = runInShell(folder, command, logFile);
    if (ended.status === 0) {
      log(`ran      ${command}`);
      continue;
    }
    const why = ended.status === null ? ended.why : `it ended with status ${ended.status}`;
    const printed =
      ended.status === null && !ended.started ? "" : `\n${readFileSync(logFile, "utf8").trimEnd().slice(-2000)}`;
    return `${asCode(command)} did not do its part: ${why}. Tell the person${printed}`;
  }
  return null;
}
