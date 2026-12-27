// How a text is shown on one line, quoted, cut or set under a heading, how a list in one is read, and how many words go
// in one command.

export const slashes = (path: string): string => path.replaceAll("\\", "/");

/**
 * Windows gives a program 32,767 signs for all its arguments, each quote counting twice, and past them git is not
 * started.
 */
const MOST_SIGNS = 8000;

/** Parts that each fit one command; a word longer than that is a part alone. */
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
 * Never shown as they are: a control character could end a line or move a terminal, a format character turn the text
 * around or hide in it, and a separator end a line.
 */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/** Those of `UNSEEN`, and the two that the quoting itself escapes. */
const QUOTED = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}"\\]/u;

/**
 * Quoted as git quotes a name, where it holds a character of `QUOTED`. A joiner and a soft hyphen are format characters
 * too, so a name that a script or an emoji writes with one is quoted.
 */
export function shownName(name: string): string {
  if (!QUOTED.test(name)) return name;
  // JSON leaves those from DEL on as they are: here each UTF-16 unit is escaped by itself, as JSON writes one, so that
  // `JSON.parse` gives the name back.
  return JSON.stringify(name).replaceAll(UNSEEN, (each) =>
    each
      .split("")
      .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join(""),
  );
}

export const opening = (clause: string): string => clause.charAt(0).toUpperCase() + clause.slice(1);

/**
 * Where a path that opens with a slash begins in a text: not after a sign that a folder's name can end with, as at the
 * `/root/` of `src/root/a.ts` or `src/[id]/root/a.ts`, but after `://` and after the underscores of an emphasis.
 */
const PATH_BEGINS = String.raw`(?:(?<![\p{L}\p{N}_.~)\]}@+$%/\\\-])|(?<=:\/\/)|(?<=(?:^|[\s(*])_{1,2}))`;

/**
 * What is committed holds no path of one machine. Of two folders one inside the other, the inner one has to come first,
 * as `machineFolders` gives them.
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

/** No text that a file holds begins a line of its own, moves the terminal, or shows a person other than it holds. */
export const oneLine = (text: string): string =>
  text
    .replaceAll(/[\p{Cc}\s]+/gu, " ")
    .replaceAll(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
    .trim();

/** A file that a hand wrote may hold a field longer than a lesson's. */
const CUT = 300;
export const cut = (field: string): string => (field.length > CUT ? `${field.slice(0, CUT)}…` : field);

export function asSection(card: string, prefix: string): string {
  return card.trim().replace(/^# /, `# ${prefix}`).replace(/^#/gm, "##");
}

/**
 * Control characters are shown escaped: one could move a terminal, or end the line where a reader of lines would take
 * what follows for another, as the doctor's `ok`.
 */
export const firstOf = (text: string): string =>
  (text.split(/\r?\n/)[0] ?? "").replaceAll(
    /\p{Cc}/gu,
    (each) => `\\u${each.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );

/** The mark that opens an item. `itemsOf` takes a bullet away and leaves a number, by which readers name the item. */
export const ITEM = /^(?:[-*+]|\d{1,9}[.)])\s+\S/;

export const BULLET = /^[-*+]\s+/;

/**
 * An item takes every line up to the next mark. A text with no list is one item, whole, so that what a hand wrote in
 * another form is not lost.
 */
export function itemsOf(lines: string[]): string[] {
  const items: string[][] = [[]];
  for (const line of lines) {
    if (ITEM.test(line)) items.push([line.replace(BULLET, "")]);
    else items.at(-1)?.push(line);
  }
  return items.map((item) => item.join("\n").trim()).filter((item) => item !== "");
}

/** Two symptoms that give the same are one, except where it is "". */
export const bareText = (symptom: string): string =>
  symptom
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

export const linesOf = (word: string, texts: string[], none: string): string[] =>
  texts.length === 0 ? [`${"ok".padEnd(8)} ${none}`] : texts.map((text) => `${word.padEnd(8)} ${oneLine(text)}`);
