// What the tests of this module share: what gh prints of an answer that holds nothing.

/**
 * As gh was seen to print `{}` and `[]` by a `--jq` that reads a list. No test starts gh, so each asks this what the
 * filter of a question gives.
 */
export function printedOf(filter: string, body: "{}" | "[]"): string {
  const [, whereList] = /^if type == "array" then (.+) else false end$/.exec(filter) ?? [];
  if (whereList !== undefined && body === "{}") return "false\n";
  const read = whereList ?? filter;
  if (read === "length") return "0\n";
  return read.startsWith("[.[]") ? "[]\n" : "";
}
