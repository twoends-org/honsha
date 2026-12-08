// `honsha topics`: the plugin's written practice, on request. Alone it prints the index of when to consider what;
// with a card's name it prints the card. The plugin's folder changes with every version, so a session asks this
// command and never reads the files by their path.

import { CARDS, readCard, readIndex } from "../lib/cards.ts";
import type { Log } from "../lib/project.ts";

export function topics(card: string | undefined, log: Log): void {
  if (card !== undefined) return log(readCard(card).trimEnd());
  log(`Cards: ${CARDS.join(", ")}. \`honsha topics <card>\` prints one.`);
  log("");
  log(readIndex().trimEnd());
}
