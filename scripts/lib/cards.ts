// The plugin's written practice beyond the first principles: two cards that hold for every project, one card for each
// language or platform (a pack), and an index that says when to consider what. None of it enters a session's start:
// a session asks for a card when its work calls for it, and a review's pack carries the cards to the reviewers.

import { existsSync, readdirSync, readFileSync } from "node:fs";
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
    .toSorted();
}

/**
 * What a pack knows of a repository, beside its card, in `packs/<name>.json`: no command names a pack, so that a new
 * one is a card and this file and nothing else. Both keys are optional.
 */
export interface PackFacts {
  /** The files at a project's root that show the pack, any of them: a file that is there, or one whose text matches. */
  detect: { file: string; holds?: string }[];
  /** What the pack asks of a repository as it is: the tracked files that it would not have, and what is said of each. */
  old: { files: string; says: string }[];
}

export function packFacts(name: string): PackFacts {
  const file = join(PACKS_FOLDER, `${name}.json`);
  const facts = existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Partial<PackFacts>) : {};
  return { detect: facts.detect ?? [], old: facts.old ?? [] };
}

/** The packs that the files at a project's root show. The person corrects the list in the profile where it is wrong. */
export function detectedPacks(root: string): string[] {
  const shows = ({ file, holds }: PackFacts["detect"][number]): boolean => {
    const path = join(root, file);
    return existsSync(path) && (holds === undefined || new RegExp(holds).test(readFileSync(path, "utf8")));
  };
  return knownPacks().filter((pack) => packFacts(pack).detect.some(shows));
}

/** What the packs of a project call old among its tracked files, each as the end of a line of `honsha doctor`. */
export function oldFiles(packs: string[], tracked: string[]): string[] {
  return packs.flatMap((pack) =>
    packFacts(pack).old.flatMap(({ files, says }) =>
      tracked.filter((file) => new RegExp(files).test(file)).map((file) => `${file}: ${says}`),
    ),
  );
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
  return card.trim().replace(/^# /, `# ${prefix}`).replace(/^#/gm, "##");
}
