// Readers for the project-owned config files whose settings verify checks. No YAML or JSONC library: the kit has
// no runtime dependencies, and verify needs only what these read.

export interface ListItem {
  value: string;
  /** The comment on the item's line, without the `#`. */
  comment: string;
}

export type TopLevelValue = string | number | boolean | null | ListItem[] | undefined;

// Each pattern keeps a JSON string (group 1) as it is and removes what else it matches: comments, then the commas
// before a closing bracket.
const JSON_COMMENTS = /("(?:[^"\\]|\\.)*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g;
const TRAILING_COMMAS = /("(?:[^"\\]|\\.)*")|,(?=\s*[}\]])/g;
// `value # comment`: a `#` inside quotes, or not after a space, is part of the value.
const COMMENT = /^((?:'[^']*'|"[^"]*"|[^'"])*?)(?:(?:^|\s)#(.*))?$/;

/**
 * Reads the top-level keys of a YAML file that have a scalar value or a block list of scalars, such as
 * pnpm-workspace.yaml. A key whose value is a nested mapping is present with the value undefined.
 */
export function readTopLevelYaml(text: string): Map<string, TopLevelValue> {
  const result = new Map<string, TopLevelValue>();
  // The key whose value continues on the following lines, while those lines are list items.
  let open: string | undefined;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*(#.*)?$/.test(line)) continue;
    const item = /^\s*-(?:\s+(.*))?$/.exec(line);
    if (item && open !== undefined) {
      const [value, comment] = splitComment(item[1] ?? "");
      const list = result.get(open);
      const entry = { value: String(scalar(value)), comment };
      result.set(open, Array.isArray(list) ? [...list, entry] : [entry]);
      continue;
    }
    const key = /^\S/.test(line) ? /^("[^"]*"|'[^']*'|[^\s:#'"][^:#]*?)\s*:(?:\s+(.*))?$/.exec(line) : null;
    if (!key) {
      open = undefined;
      continue;
    }
    const name = unquote(key[1] ?? "");
    const [value] = splitComment(key[2] ?? "");
    result.set(name, value === "" ? undefined : scalar(value));
    open = value === "" ? name : undefined;
  }
  return result;
}

/** Parses JSON that may hold comments and trailing commas, as tsconfig.json may. */
export function parseJsonc(text: string): unknown {
  return JSON.parse(text.replace(JSON_COMMENTS, keepString).replace(TRAILING_COMMAS, keepString)) as unknown;
}

function keepString(_match: string, quoted: string | undefined): string {
  return quoted ?? "";
}

function splitComment(text: string): [string, string] {
  const [, value = text, comment = ""] = COMMENT.exec(text) ?? [];
  return [value.trim(), comment.trim()];
}

function scalar(text: string): string | number | boolean | null {
  if (/^(["']).*\1$/.test(text)) return unquote(text);
  if (text === "true" || text === "false") return text === "true";
  if (text === "null" || text === "~") return null;
  if (/^[-+]?(\d+|\d*\.\d+)$/.test(text)) return Number(text);
  return text;
}

function unquote(text: string): string {
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1).replace(/''/g, "'");
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) return text.slice(1, -1);
  return text;
}
