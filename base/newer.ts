// Whether a newer version of the plugin is published than the copy that Claude Code installed: every commit of the
// default branch is a version. The start of a session asks once a day at most, and `honsha doctor` whenever it runs.
// It only says so: the update is the person's to run.

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { publishedHead } from "./git.ts";
import { asObject, asText } from "./json.ts";
import { homeFolder, type Installed, installed, PLUGIN_ROOT } from "./paths.ts";

/** Asks for the last commit of the default branch at an address; null where nothing answered in time. */
type Ask = (address: string) => string | null;

/** What the installed copy is beside what is published; null where the folder is no installed copy. */
export interface Standing {
  copy: Installed;
  /** The commit that is published and is not this copy's, null where this copy is the last, or undefined where nobody said. */
  newer: string | null | undefined;
}

const COMMIT = /^[0-9a-f]{40,64}$/;

/** The answer of the day, in the person's home: it holds for the copy that asked, since a later one may be past it. */
const keptFile = (home: string): string => join(home, "published.json");

function objectAt(file: string): Record<string, unknown> {
  try {
    return asObject(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return {};
  }
}

function standing(copy: Installed, published: string | null): Standing {
  if (published === null || !COMMIT.test(published)) return { copy, newer: undefined };
  return { copy, newer: published.startsWith(copy.commit) ? null : published };
}

/** Whether what is kept is an answer of this day to this copy. */
const holds = (kept: Record<string, unknown>, today: string, copy: Installed): boolean =>
  kept.day === today && kept.asked === copy.commit;

/** Asks what is published, and keeps the answer for the day: where nobody answered, one that was given that day stays. */
export function askPublished(
  today: string,
  plugin = PLUGIN_ROOT,
  home = homeFolder(),
  ask: Ask = publishedHead,
): Standing | null {
  const copy = installed(plugin);
  const address = asText(objectAt(join(plugin, ".claude-plugin", "plugin.json")).repository);
  if (copy === null || address === "") return null;
  const published = ask(address);
  const kept = objectAt(keptFile(home));
  if (published === null && holds(kept, today, copy) && COMMIT.test(asText(kept.published)))
    return standing(copy, null);
  try {
    mkdirSync(home, { recursive: true });
    writeFileSync(keptFile(home), `${JSON.stringify({ day: today, asked: copy.commit, published })}\n`);
  } catch {
    // An answer that cannot be kept is asked for again.
  }
  return standing(copy, published);
}

/** How the person takes the newer version. */
export const updateWith = ({ name }: Installed): string =>
  `\`claude plugin update ${name}\` in a terminal, for the sessions that start after it`;

/**
 * The line of a session's start, or nothing. It is asked for once a day, answered or not, so that a machine with no
 * network waits once; and not at all where the person has Claude Code send nothing that it can do without.
 */
export function newerAtStart(
  today: string,
  plugin = PLUGIN_ROOT,
  home = homeFolder(),
  ask: Ask = publishedHead,
): string {
  const copy = installed(plugin);
  if (copy === null) return "";
  const kept = objectAt(keptFile(home));
  const known = holds(kept, today, copy);
  if (!known && (process.env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC ?? "") !== "") return "";
  const found = known ? standing(copy, asText(kept.published)) : askPublished(today, plugin, home, ask);
  if (found === null || typeof found.newer !== "string") return "";
  return `- A newer version of this plugin is published. Tell the person, with your first answer: ${updateWith(copy)}.\n`;
}
