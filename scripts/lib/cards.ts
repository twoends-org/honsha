// The plugin's written practice beyond the first principles: two cards that hold for every project, one card for each
// language or platform (a pack), and an index that says when to consider what. None of it enters a session's start:
// a session asks for a card when its work calls for it, and a review's pack carries the cards to the reviewers.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { PLUGIN_ROOT } from "./paths.ts";

/** The cards that hold for every project. */
export const CORE_CARDS = ["code", "security"];

const CORE_FOLDER = join(PLUGIN_ROOT, "core");
const PACKS_FOLDER = join(PLUGIN_ROOT, "packs");

/** The packs that the plugin has. A project names its own in its profile. */
export function knownPacks(): string[] {
  return readdirSync(PACKS_FOLDER)
    .filter((file) => file.endsWith(".md"))
    .map((file) => file.replace(/\.md$/, ""))
    .sort();
}

/** The cards of a project with these packs, the core's first. */
export function cardNames(packs: string[]): string[] {
  return [...CORE_CARDS, ...packs];
}

export function readCard(name: string): string {
  if (CORE_CARDS.includes(name)) return readFileSync(join(CORE_FOLDER, `${name}.md`), "utf8");
  if (knownPacks().includes(name)) return readFileSync(join(PACKS_FOLDER, `${name}.md`), "utf8");
  throw new Error(`"${name}" is no card: the cards are ${cardNames(knownPacks()).join(", ")}`);
}

export function readIndex(): string {
  return readFileSync(join(CORE_FOLDER, "index.md"), "utf8");
}

/** A card as a part of a larger document: its title and its headings one level down, under this prefix. */
export function asSection(card: string, prefix: string): string {
  return card
    .trim()
    .replace(/^# /, `# ${prefix}`)
    .replace(/^#/gm, "##");
}
