// The written practice beyond the first principles: two cards that hold for every project, and an index that says
// when to consider what. None of this enters a session's start: a session asks for a card when its work calls for
// it, and a review's pack carries the cards to the reviewers.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_ROOT } from "./paths.ts";

/** The cards, which hold for every project. */
export const CARDS = ["code", "security"];

const CORE_FOLDER = join(PLUGIN_ROOT, "core");

export function readCard(name: string): string {
  if (!CARDS.includes(name)) throw new Error(`"${name}" is no card: the cards are ${CARDS.join(", ")}`);
  return readFileSync(join(CORE_FOLDER, `${name}.md`), "utf8");
}

export function readIndex(): string {
  return readFileSync(join(CORE_FOLDER, "index.md"), "utf8");
}

/** A card as a part of a larger document: its title and its headings one level down, under this prefix. */
export function asSection(card: string, prefix: string): string {
  return card.trim().replace(/^# /, `# ${prefix}`).replace(/^#/gm, "##");
}
