// The contracts a change touches (design §9 "Blast radius"): a cheap heuristic over the committed diff. Each rule
// names something that callers outside the diff may rely on and finds it by path, by changed line, or both. A miss
// is not a hole: the reviewer reads the whole diff too.
import { matchAny } from "../../lib/glob.ts";

interface FileDiff {
  /** POSIX path after the change. */
  path: string;
  added: string[];
  removed: string[];
}

interface Rule {
  what: string;
  /** The paths the rule reads (every path when absent), and those it skips. */
  files?: string[];
  skip?: string[];
  /** A changed line that touches the contract, which the entry shows; without it, any change to the file does. */
  lines?: RegExp;
}

const CODE = "*.{js,jsx,mjs,cjs,ts,tsx,mts,cts}";
const RULES: Rule[] = [
  { what: "exports", files: [CODE], lines: /^(?:export\b|module\.exports\b|exports\.\w)/ },
  { what: "environment variables", lines: /\bprocess\.env\b|\bimport\.meta\.env\b/ },
  {
    what: "command options",
    files: [CODE],
    lines: /\.option\(\s*["'`]-|^["']?[a-z][\w-]*["']?\s*:\s*\{\s*type:\s*["'](?:boolean|string)["']/,
  },
  {
    what: "package interface",
    files: ["package.json"],
    lines: /"(?:exports|imports|bin|main|module|types)"\s*:|"\.\//,
  },
  {
    what: "configuration",
    files: ["*.{json,jsonc,yaml,yml,toml,ini}", ".npmrc", "*.config.{js,mjs,cjs,ts,mts,cts}"],
    skip: ["package.json", "{pnpm-lock.yaml,package-lock.json}", "**/{test,tests,__tests__,fixtures}/**"],
  },
];
const SHOWN = 4;

/** Splits a unified diff into the added and removed lines of each file. */
export function parseDiff(text: string): FileDiff[] {
  const files: FileDiff[] = [];
  let current: FileDiff | undefined;
  let inHunk = false;
  for (const line of text.split("\n")) {
    // `diff --git a/<old> b/<new>`, quoted when a path has unusual characters.
    const header = /^diff --git .* "?b\/(.*?)"?$/.exec(line);
    if (header) {
      current = { path: header[1] ?? "", added: [], removed: [] };
      files.push(current);
      inHunk = false;
    } else if (line.startsWith("@@")) {
      inHunk = true;
    } else if (inHunk && line.startsWith("+")) {
      current?.added.push(line.slice(1));
    } else if (inHunk && line.startsWith("-")) {
      current?.removed.push(line.slice(1));
    }
  }
  return files;
}

/** One entry per contract and file, with the changed lines that touch it. */
export function contractEntries(files: FileDiff[]): string[] {
  const entries = new Map<string, string[]>();
  for (const file of files) {
    const changed = changedLines(file);
    for (const { what, files: paths, skip = [], lines } of RULES) {
      if ((paths && !matchAny(file.path, paths)) || matchAny(file.path, skip)) continue;
      const shown = lines ? changed.filter((change) => lines.test(change.slice(2))) : [];
      if (lines && shown.length === 0) continue;
      const key = `${what} in ${file.path}`;
      entries.set(key, [...(entries.get(key) ?? []), ...shown]);
    }
  }
  return [...entries].map(([key, shown]) => `[contract] ${key}${shown.length === 0 ? "" : `: ${list(shown)}`}`);
}

/** The lines the change removes ("- ") and adds ("+ "), trimmed; a line that only moved is not a change. */
function changedLines({ added, removed }: FileDiff): string[] {
  const before = new Set(removed.map((line) => line.trim()));
  const after = new Set(added.map((line) => line.trim()));
  const only = (lines: Set<string>, other: Set<string>, sign: string) =>
    [...lines].filter((line) => !other.has(line)).map((line) => `${sign} ${line}`);
  return [...only(before, after, "-"), ...only(after, before, "+")];
}

function list(items: string[]): string {
  const cut = items.slice(0, SHOWN).map((item) => (item.length > 120 ? `${item.slice(0, 117)}...` : item));
  return items.length > SHOWN ? `${cut.join(" | ")} | and ${items.length - SHOWN} more` : cut.join(" | ");
}
