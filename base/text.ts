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
 * Never shown as they are in a name that is quoted or a text set as code: a control character could end a line or move a
 * terminal, a format character turn the text around or hide in it, another that nobody sees hide in it too, and a
 * separator end a line. It holds each that `oneLine` takes out: one that went from inside a quotation would join what
 * stood on its two sides.
 */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}]/gu;

/** Those of `UNSEEN`, and the two that the quoting itself escapes. */
const QUOTED = /[\p{Cc}\p{Cf}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}"\\]/u;

/** Each UTF-16 unit by itself, as JSON writes one, so that `JSON.parse` gives the text back. */
const escaped = (text: string, signs = UNSEEN): string =>
  text.replaceAll(signs, (each) =>
    each
      .split("")
      .map((unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`)
      .join(""),
  );

/**
 * What moves a terminal or turns the text around, but a tab and the end of a line. The rest of `UNSEEN` is not here: an
 * emoji and some scripts are written with it, and a line may be there to be copied, with a path or a title in it.
 */
const UNPRINTED = /(?![\t\n]|\r\n)[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu;

/**
 * All that a command or a hook of the session prints goes through this, whoever wrote the words in it. It leaves the ends
 * of the lines: a text that is to stay on one goes through `oneLine` or `asCode` before.
 */
export const printed = (text: string): string => escaped(text, UNPRINTED);

/**
 * Quoted as git quotes a name, where it holds a character of `QUOTED`. A joiner, a soft hyphen and what gives an emoji
 * its colours are among them, so a name that a script or an emoji writes with one is quoted.
 */
export function shownName(name: string): string {
  if (!QUOTED.test(name)) return name;
  // JSON leaves those from DEL on as they are.
  return escaped(JSON.stringify(name));
}

/**
 * One form for the names that a disk of Windows or of macOS takes for one, while git tells them apart: whatever their
 * capitals, with `ß` as `ss` and a ligature as its letters, and with an accent composed in one way.
 */
export const folded = (name: string): string => name.toLowerCase().toUpperCase().toLowerCase().normalize("NFC");

/**
 * As code in Markdown, behind more backquotes than the text itself has in a row and on one line, so that nothing in it
 * ends the span. A text that is empty is shown as a blank: two marks with nothing between them would open a span.
 */
export function asCode(given: string): string {
  const text = escaped(given) || " ";
  const longest = Math.max(0, ...(text.match(/`+/g) ?? []).map((run) => run.length));
  if (longest === 0) return `\`${text}\``;
  const mark = "`".repeat(longest + 1);
  return `${mark} ${text} ${mark}`;
}

/** For a path from the repository's root, which a commit names as it likes. */
export const asPath = (path: string): string => asCode(shownName(path));

/** Every sign that a reader may take for the end of a line ends one here, so that no line of the text is left unquoted. */
export const quoted = (text: string): string[] =>
  text.split(/\r\n|[\n\v\f\r\u0085\u2028\u2029]/).map((line) => `> ${line}`.trimEnd());

const BRANCH_SIGNS = 60;
/** What is not seen, or is seen as a space, as the blank of braille is; and the backtick. */
const NO_NAME = /[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800`]/u;

/**
 * Whoever makes a branch chooses its name, and git takes one that reads as a sentence, by the spaces of other scripts
 * too. It is set apart as a name, short and on one line, and nothing in it ends the quotation.
 */
export function shownBranch(name: string): string {
  const signs = [...name];
  const kept = signs.slice(0, BRANCH_SIGNS).map((sign) => (NO_NAME.test(sign) ? "?" : sign));
  return `\`${kept.join("")}${signs.length > BRANCH_SIGNS ? "…" : ""}\``;
}

export const opening = (clause: string): string => clause.charAt(0).toUpperCase() + clause.slice(1);

/**
 * Where a path that opens with a slash begins in a text: not after a sign that a folder's name can end with, as at the
 * `/root/` of `src/root/a.ts` or `src/[id]/root/a.ts`, but after `://` and after the underscores of an emphasis.
 */
const PATH_BEGINS = String.raw`(?:(?<![\p{L}\p{N}_.~)\]}@+$%/\\\-])|(?<=:\/\/)|(?<=(?:^|[\s(*])_{1,2}))`;

/**
 * What is committed holds no path of one machine, neither as it is nor as `asCode` shows it. Of two folders one inside
 * the other, the inner one has to come first, as `machineFolders` gives them.
 */
export function withoutFolders(text: string, folders: string[]): string {
  return folders.reduce((left, folder) => {
    const forward = slashes(folder).replace(/\/+$/, "");
    if (forward === "") return left;
    // A drive's letter, or a share's two slashes, stands nowhere else in a path.
    if (!/^\/(?!\/)/.test(forward))
      return [`${forward}/`, `${forward.replaceAll("/", "\\")}\\`]
        .flatMap((path) => [path, escaped(path)])
        .reduce((rest, path) => rest.replaceAll(path, ""), left);
    const written = [`${forward}/`, escaped(`${forward}/`)].map((path) => RegExp.escape(path)).join("|");
    return left.replaceAll(new RegExp(`${PATH_BEGINS}(?:${written})`, "gu"), "");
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

/** What others wrote, as on the host or in a database, where a line of the plugin's names it: none of it passes for the plugin's. */
export const asData = (text: string): string => asCode(cut(text));

export function asSection(card: string, prefix: string): string {
  return card.trim().replace(/^# /, `# ${prefix}`).replace(/^#/gm, "##");
}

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

/**
 * Git quotes a name that holds a double quote, a backslash or a control character, as `+++ "b/<name>"` with C escapes
 * and octal ones, even with `-z`. A name that holds a space is followed by a tab. U+2028 and U+2029 stand as they are.
 */
const ADDED_TO = /^\+\+\+ (?:"b\/((?:[^"\\]|\\(?:[abtnvfr"\\]|[0-3][0-7]{2}))*)"|b\/(.+?))\t?\r?$/s;

const ESCAPED: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, "\\": 92 };

/** Each escape stands for a byte and not for a character: `\303\251` is `é`, in UTF-8. */
function unquoted(name: string): string {
  const parts = name.split(/(\\[0-3][0-7]{2}|\\.)/).map((part, index) => {
    if (index % 2 === 0) return Buffer.from(part, "utf8");
    return Buffer.of(part.length === 4 ? Number.parseInt(part.slice(1), 8) : (ESCAPED[part.slice(1)] ?? 0));
  });
  return Buffer.concat(parts).toString("utf8");
}

/** The file that a line `+++` of a patch names, by the name that git holds, or null where it names none. */
export function addedTo(line: string): string | null {
  const [, inQuotes, plain] = ADDED_TO.exec(line) ?? [];
  return inQuotes === undefined ? (plain ?? null) : unquoted(inQuotes);
}
