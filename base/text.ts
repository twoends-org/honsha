// How a text is shown on one line, quoted, cut or set under a heading, how a list in one is read, and how many words go
// in one command.

/** A path with forward slashes, as git writes one and as the plugin shows one on every system. */
export const slashes = (path: string): string => path.replaceAll("\\", "/");

/**
 * How many signs of names, paths or commits one git is given: Windows gives a program 32,767 for all its arguments,
 * each quote counting twice, and past them git is not started.
 */
const MOST_SIGNS = 8000;

/** These words in as many parts as it takes for each to fit one command, or to be one word alone. */
export function inParts(words: string[]): string[][] {
  const parts: string[][] = [];
  let left = 0;
  for (const word of words) {
    const last = parts.at(-1);
    if (last === undefined || word.length > left) {
      parts.push([word]);
      left = MOST_SIGNS;
    } else last.push(word);
    left -= word.length + 1;
  }
  return parts;
}

/**
 * The characters that a name never shows as they are: a control character could end a line or move a terminal, a
 * format character could turn the text around or hide in it, and a separator of lines or of paragraphs could end a
 * line.
 */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** The characters for which a name is shown quoted: those, and the two that the quoting itself escapes. */
const QUOTED = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}"\\]/u;

/**
 * A name as a reader is shown it: as it is, or in double quotes, with every character that is never shown escaped,
 * where it holds one, a double quote or a backslash, as git writes such a name. The pack and the terminal show it on
 * one line. A joiner and a soft hyphen are format characters too, so a name that a script or an emoji writes with one
 * is quoted. It is the one way that the plugin quotes a name for a reader.
 */
export function shownName(name: string): string {
  if (!QUOTED.test(name)) return name;
  // What JSON leaves of them, from DEL on, is escaped as the rest: each UTF-16 unit by itself, as JSON writes one, so
  // that `JSON.parse` gives the name back.
  return JSON.stringify(name).replaceAll(UNSEEN, (each) =>
    each
      .split("")
      .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join(""),
  );
}

/** A clause as the opening of a sentence. */
export const opening = (clause: string): string => clause.charAt(0).toUpperCase() + clause.slice(1);

/**
 * Where a path that opens with a slash begins in a text: not after a sign that a folder's name can end with, so that
 * the `/root/` of `src/root/a.ts` or of `src/[id]/root/a.ts` begins none; but after `://`, and after the underscores
 * of an emphasis.
 */
const PATH_BEGINS = String.raw`(?:(?<![\p{L}\p{N}_.~)\]}@+$%/\\\-])|(?<=:\/\/)|(?<=(?:^|[\s(*])_{1,2}))`;

/**
 * A text without these folders before its paths, however the slashes lean: what is committed holds no path of one
 * machine. Of two folders one inside the other, the inner one comes first, as `machineFolders` gives them.
 */
export function withoutFolders(text: string, folders: string[]): string {
  return folders.reduce((left, folder) => {
    const forward = slashes(folder).replace(/\/+$/, "");
    if (forward === "") return left;
    // A drive's letter, or a share's two slashes, stands nowhere else in a path.
    if (!/^\/(?!\/)/.test(forward))
      return left.replaceAll(`${forward}/`, "").replaceAll(`${forward.replaceAll("/", "\\")}\\`, "");
    return left.replaceAll(new RegExp(PATH_BEGINS + RegExp.escape(`${forward}/`), "gu"), "");
  }, text);
}

/**
 * A text on one line, with no control character and none that its reader cannot see: a line of a list is one thing,
 * and no text that a file holds begins a line of its own, moves the terminal, or shows a person other than it holds.
 */
export const oneLine = (text: string): string =>
  text
    .replaceAll(/[\p{Cc}\s]+/gu, " ")
    .replaceAll(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
    .trim();

/** A field as its reader is shown it: a file that a hand wrote may hold one longer than a lesson's. */
const CUT = 300;
export const cut = (field: string): string => (field.length > CUT ? `${field.slice(0, CUT)}…` : field);

/** A card as a part of a larger document: its title and its headings one level down, under this prefix. */
export function asSection(card: string, prefix: string): string {
  return card.trim().replace(/^# /, `# ${prefix}`).replace(/^#/gm, "##");
}

/**
 * The first line of what a program printed, its control characters shown escaped: one could move a terminal, or end
 * the line where a reader of lines would take what follows for another, as the doctor's `ok`.
 */
export const firstOf = (text: string): string =>
  (text.split(/\r?\n/)[0] ?? "").replaceAll(
    /\p{Cc}/gu,
    (each) => `\\u${each.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

/** The mark that opens an item at the start of a line: a bullet, or a number, which its readers name the item by. */
export const ITEM = /^(?:[-*+]|\d{1,9}[.)])\s+\S/;

export const BULLET = /^[-*+]\s+/;

/**
 * The items of a text. One opens at each mark of a list that starts a line, and takes every line up to the next: a
 * text with no list is one item, whole, so that what a hand wrote in another form is not lost.
 */
export function itemsOf(lines: string[]): string[] {
  const items: string[][] = [[]];
  for (const line of lines) {
    if (ITEM.test(line)) items.push([line.replace(BULLET, "")]);
    else items.at(-1)?.push(line);
  }
  return items.map((item) => item.join("\n").trim()).filter((item) => item !== "");
}

/** A symptom by its letters and digits alone, of any script: two that give the same are one, but where it is "". */
export const bareText = (symptom: string): string =>
  symptom
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** A line for each of these texts, after the word that says what they are; one that says `ok` where there is none. */
export const linesOf = (word: string, texts: string[], none: string): string[] =>
  texts.length === 0 ? [`${"ok".padEnd(8)} ${none}`] : texts.map((text) => `${word.padEnd(8)} ${oneLine(text)}`);
