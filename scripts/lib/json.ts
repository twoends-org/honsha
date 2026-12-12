// What the files of one JSON object share, the profile and those that the plugin keeps in the person's home: what is
// wrong with one is said with the file's name and where it breaks, and never with a word of its text. The parser's own
// message quotes a piece of the text, and the plugin says the error in its own voice, to a session too, as the start
// context does with the profile's: so only the line and the column are kept of it, as digits, and a key of the file
// that an error names is repeated only where it is a plain word, through `shownKey`.

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * A key of one of these files as an error names it. The key's name is the file's text, and the error is told to a
 * session too: only a plain word of 40 signs at most is repeated, in quotes, and a name of any other form, which may
 * hold a line of its own or a sentence, is said to be none.
 */
export function shownKey(key: string): string {
  return /^\w{1,40}$/.test(key) ? `"${key}"` : "a key whose name is no plain word";
}

/** The one JSON object of a file's text. `file` is the file's name, and `holds` says what the object is made of. */
export function parseObject(text: string, file: string, holds: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    // Node gives the position at the end of its message, and for some errors none.
    const at = /\(line (\d+) column (\d+)\)\s*$/.exec(error instanceof Error ? error.message : "");
    const where = at === null ? "" : `: it breaks at line ${at[1]}, column ${at[2]}`;
    throw new Error(`${file} is not JSON${where}`, { cause: error });
  }
  if (!isObject(parsed)) throw new Error(`${file} must hold one JSON object, ${holds}`);
  return parsed;
}
