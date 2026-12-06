// `honsha topics`: the plugin's written practice, on request. Alone it prints the index of when to consider what;
// with a card's name it prints the card. The plugin's folder changes with every version, so a session asks this
// command and never reads the files by their path.

import { cardNames, readCard, readIndex } from "../lib/cards.ts";
import { findProjectRoot } from "../lib/paths.ts";
import { readProfile } from "../lib/profile.ts";
import type { Log } from "../lib/project.ts";

export function topics(folder: string, card: string | undefined, log: Log): void {
  if (card !== undefined) return log(readCard(card).trimEnd());
  const root = findProjectRoot(folder);
  const packs = root === null ? [] : readProfile(root).packs;
  log(`Cards: ${cardNames(packs).join(", ")}. \`honsha topics <card>\` prints one.`);
  log("");
  log(readIndex().trimEnd());
}
