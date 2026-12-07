// What the files that the plugin keeps in the person's home share: each holds one JSON object, and what is wrong with
// one is said with the file's name, to a person who did not write it by hand.

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The one JSON object of a file's text. `file` is the file's name, and `holds` says what the object is made of. */
export function parseObject(text: string, file: string, holds: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    const why = (error instanceof Error ? error.message : String(error)).replaceAll(/\s+/g, " ");
    throw new Error(`${file} is not JSON: ${why}`, { cause: error });
  }
  if (!isObject(parsed)) throw new Error(`${file} must hold one JSON object, ${holds}`);
  return parsed;
}
