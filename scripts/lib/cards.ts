// The written practice beyond the first principles: two cards that hold for every project, one card for each language
// or platform (a pack), and an index that says when to consider what. The core's cards and the index are the plugin's.
// The packs are the hub's, in its folder `packs`: a machine that names no hub has none, and a project that names a pack
// which its machine lacks is told so and goes on without it. None of this enters a session's start: a session asks for
// a card when its work calls for it, and a review's pack carries the cards to the reviewers.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { readHub } from "./hub.ts";
import { isObject, parseObject } from "./json.ts";
import { homeFolder, PLUGIN_ROOT } from "./paths.ts";

/** The cards that hold for every project. */
export const CORE_CARDS = ["code", "security"];

const CORE_FOLDER = join(PLUGIN_ROOT, "core");

/** The folder of a hub that holds its packs: `<name>.md`, a pack's card, and beside it `<name>.json`. */
const PACKS_FOLDER = "packs";

/** A pack's name, which is the name of its files too: a profile can name a pack that its machine does not have. */
export const PACK_NAME = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Where the packs of this machine are, or null where it names no hub. A file of the hub's that cannot be read names
 * none here: what is wrong with it is `honsha hub`'s and `honsha doctor`'s to say, and no work stops for it.
 */
export function packsFolder(home?: string): string | null {
  try {
    // A machine that can name no home is one of those that name no hub.
    const hub = readHub(home ?? homeFolder());
    return hub === null ? null : join(hub, PACKS_FOLDER);
  } catch {
    return null;
  }
}

/** Whether a path is a file that is there, or a link to one: a folder of that name is not. */
function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** A file's text as its author wrote it, whatever their editor put around it: no mark of its encoding, and one kind of line end. */
function readText(path: string): string {
  return readFileSync(path, "utf8").replace(/^﻿/, "").replaceAll("\r\n", "\n");
}

/**
 * The packs that this machine has: the cards of that folder whose name a profile can hold, and that is not a card of
 * the core's. A project names its own in its profile.
 */
export function knownPacks(folder = packsFolder()): string[] {
  if (folder === null) return [];
  try {
    return readdirSync(folder)
      .filter((file) => file.endsWith(".md"))
      .map((file) => file.replace(/\.md$/, ""))
      .filter((name) => PACK_NAME.test(name) && !CORE_CARDS.includes(name) && isFile(join(folder, `${name}.md`)))
      .toSorted();
  } catch {
    // A hub that is gone, or that holds no folder of packs, has none.
    return [];
  }
}

/** The packs that a project names, as this machine has them: those that its hub holds, and those not found here. */
export function packsHere(named: string[], folder = packsFolder()): { found: string[]; absent: string[] } {
  const known = knownPacks(folder);
  return {
    found: named.filter((pack) => known.includes(pack)),
    absent: named.filter((pack) => !known.includes(pack)),
  };
}

/** What a command that reads the cards says of each pack that the project names and this machine lacks. */
export function absentLines(absent: string[]): string[] {
  return absent.map(
    (pack) =>
      `The pack \`${pack}\`, which the profile names, is not found on this machine: its card is not read here. \`honsha doctor\` says which hub the machine has.`,
  );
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

function isPattern(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try {
    return new RegExp(value) instanceof RegExp;
  } catch {
    return false;
  }
}

/** Whether an object holds these keys and no other: a key that is misspelt is not silently ignored. */
function holdsOnly(value: Record<string, unknown>, keys: string[]): boolean {
  return Object.keys(value).every((key) => keys.includes(key));
}

/** A file's name at a project's root, and nothing that leads out of it. */
function isRootFile(value: unknown): value is string {
  return typeof value === "string" && /^[\w.-]+$/.test(value) && !/^\.+$/.test(value);
}

function isDetect(value: unknown): value is PackFacts["detect"][number] {
  return (
    isObject(value) &&
    holdsOnly(value, ["file", "holds"]) &&
    isRootFile(value.file) &&
    (value.holds === undefined || isPattern(value.holds))
  );
}

/** What is said of a file is the end of a line that a session reads: one line, and no character that writes another. */
function isOld(value: unknown): value is PackFacts["old"][number] {
  return (
    isObject(value) &&
    holdsOnly(value, ["files", "says"]) &&
    isPattern(value.files) &&
    typeof value.says === "string" &&
    value.says.trim() !== "" &&
    !/\p{Cc}/u.test(value.says)
  );
}

/** Reads the file of what a pack knows, which a hub's owner wrote and no test of the plugin read: throws what is wrong with it. */
function readFacts(name: string, folder: string): PackFacts {
  const path = join(folder, `${name}.json`);
  if (!existsSync(path)) return { detect: [], old: [] };
  const file = `${PACKS_FOLDER}/${name}.json`;
  let text: string;
  try {
    text = readText(path);
  } catch (error) {
    throw new Error(`${file} cannot be read: ${error instanceof Error ? error.message : String(error)}`, {
      cause: error,
    });
  }
  const { detect = [], old = [], ...more } = parseObject(text, file, "with `detect`, `old` or both");
  const [other] = Object.keys(more);
  if (other !== undefined) throw new Error(`${file} holds "${other}", and it holds \`detect\` and \`old\` alone`);
  if (!Array.isArray(detect) || !detect.every(isDetect)) {
    throw new Error(
      `${file}: \`detect\` must be a list of {"file", "holds"}: the name of a file at a project's root and, where its text has to match one, a pattern`,
    );
  }
  if (!Array.isArray(old) || !old.every(isOld)) {
    throw new Error(
      `${file}: \`old\` must be a list of {"files", "says"}: a pattern of the tracked files, and what is said of each, in one line`,
    );
  }
  return { detect, old };
}

/** What a pack knows of a repository. A file that is wrong knows nothing: `honsha doctor` says what is wrong with it. */
export function packFacts(name: string, folder = packsFolder()): PackFacts {
  try {
    if (folder !== null) return readFacts(name, folder);
  } catch {
    // Nothing, below.
  }
  return { detect: [], old: [] };
}

/** What is wrong with the file of what a pack knows, as the end of a line of `honsha doctor`, or null. */
export function factsProblem(name: string, folder: string): string | null {
  try {
    readFacts(name, folder);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

/** The packs that the files at a project's root show. The person corrects the list in the profile where it is wrong. */
export function detectedPacks(root: string, folder = packsFolder()): string[] {
  const shows = ({ file, holds }: PackFacts["detect"][number]): boolean => {
    const path = join(root, file);
    if (holds === undefined) return existsSync(path);
    try {
      return new RegExp(holds).test(readFileSync(path, "utf8"));
    } catch {
      // No such file, or a folder of that name.
      return false;
    }
  };
  return knownPacks(folder).filter((pack) => packFacts(pack, folder).detect.some(shows));
}

/** What the packs of a project call old among its tracked files, each as the end of a line of `honsha doctor`. */
export function oldFiles(packs: string[], tracked: string[], folder = packsFolder()): string[] {
  return packs.flatMap((pack) =>
    packFacts(pack, folder).old.flatMap(({ files, says }) =>
      tracked.filter((file) => new RegExp(files).test(file)).map((file) => `${file}: ${says}`),
    ),
  );
}

/** The cards of a project with these packs, the core's first. */
export function cardNames(packs: string[]): string[] {
  return [...CORE_CARDS, ...packs];
}

/** A card of the core's, or of a pack that this machine has: a pack that it lacks is no card here. */
export function readCard(name: string, folder = packsFolder()): string {
  if (CORE_CARDS.includes(name)) return readFileSync(join(CORE_FOLDER, `${name}.md`), "utf8");
  const packs = knownPacks(folder);
  if (folder !== null && packs.includes(name)) return readText(join(folder, `${name}.md`));
  throw new Error(`"${name}" is no card on this machine: the cards are ${cardNames(packs).join(", ")}`);
}

/** The most lines of a card: it is read whole, by a session and by a reviewer, so it stays a card. */
const CARD_LINES = 70;

/**
 * What is wrong with a card's text, as the end of a line of `honsha doctor`, or null. A card opens with its one title
 * and says when it is due, which is how it becomes a section of a pack that a reviewer reads, and it stays short.
 */
export function cardProblem(card: string): string | null {
  if (!/^# .+\n\nWhen: /.test(card)) {
    return "it must open with its title, `# <title>`, and after an empty line say when it is due, `When: …`";
  }
  if (card.match(/^# /gm)?.length !== 1) return "it must hold one title, with its headings one level down";
  // The newline that ends the last line opens no other.
  const lines = card.replace(/\n$/, "").split("\n").length;
  return lines > CARD_LINES ? `it is ${lines} lines long, and a card is ${CARD_LINES} at most` : null;
}

export function readIndex(): string {
  return readFileSync(join(CORE_FOLDER, "index.md"), "utf8");
}

/** A card as a part of a larger document: its title and its headings one level down, under this prefix. */
export function asSection(card: string, prefix: string): string {
  return card.trim().replace(/^# /, `# ${prefix}`).replace(/^#/gm, "##");
}
