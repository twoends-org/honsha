// `honsha topics`: the plugin's written practice, on request. Alone it prints the index of when to consider what;
// with a card's name it prints the card. The plugin's folder changes with every version, so a session asks this
// command and never reads the files by their path.

import { absentLines, cardNames, packsHere, readCard, readIndex } from "../lib/cards.ts";
import { findProjectRoot } from "../lib/paths.ts";
import { readProfile } from "../lib/profile.ts";
import type { Log } from "../lib/project.ts";

export function topics(folder: string, card: string | undefined, log: Log): void {
  if (card !== undefined) return log(readCard(card).trimEnd());
  const root = findProjectRoot(folder);
  // The cards that can be printed here: a pack that this machine lacks is said, and is none of them.
  const { found, absent } = packsHere(root === null ? [] : readProfile(root).packs);
  log(`Cards: ${cardNames(found).join(", ")}. \`honsha topics <card>\` prints one.`);
  for (const line of absentLines(absent)) log(line);
  log("");
  log(readIndex().trimEnd());
}
