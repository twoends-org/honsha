// No personal name reaches a public repository (core, "Personal data"; design §15). The list is private, so nothing
// here prints a name: a hit is reported by its place only, with any name in that place masked.
//
// On a host the list is generated, so that a project is covered as soon as it exists: the owner and the name of every
// repository the signed-in gh account can reach, plus names.txt in the host folder for the names that no repository
// carries (the person, clients). names.txt holds one name per line; blank and `#` lines are ignored; `!word` drops a
// generated name that is a common word. In CI the list is the HONSHA_NAMES variable, from an environment secret.
// The repository under scan never counts its own owner and name: they are public as its address.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { CliError } from "./errors.ts";
import { runOk } from "./exec.ts";
import { ghOk, type GhRunner } from "./gh.ts";

export const NAMES_FILE = "names.txt";

export function parseNames(text: string): { names: string[]; drops: string[] } {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("#"));
  return { names: lines.filter((line) => !line.startsWith("!")), drops: lines.filter((line) => line.startsWith("!")).map((line) => line.slice(1).trim()) };
}

/** The host's list. Without names.txt there is no list, and the scan refuses rather than pass. */
export async function hostNames(gh: GhRunner, hostDir: string): Promise<string[]> {
  const file = path.join(hostDir, NAMES_FILE);
  if (!existsSync(file)) {
    throw new CliError(
      `no names list on this host: the person creates ${file}, one name per line: their own, their clients', any name that no repository carries`,
    );
  }
  const { names, drops } = parseNames(readFileSync(file, "utf8"));
  const repos = await ghOk(gh, ["api", "--paginate", "user/repos?per_page=100", "--jq", ".[].full_name"]);
  const dropped = new Set(drops.map((name) => name.toLowerCase()));
  const generated = repos.split(/\s+/).flatMap((repo) => repo.split("/")).filter((name) => name !== "" && !dropped.has(name.toLowerCase()));
  return [...new Set([...names, ...generated])];
}

/** The list in CI, from the environment secret. An empty one fails: the scan must not pass by being skipped. */
export function ciNames(env: NodeJS.ProcessEnv): string[] {
  const { names } = parseNames(env["HONSHA_NAMES"] ?? "");
  if (names.length === 0) throw new CliError("no names list: HONSHA_NAMES is empty, and CI fails closed (the environment `names` holds it)");
  return names;
}

/** The list without the scanned repository's own owner and name (owner/name). */
export function withoutRepo(names: readonly string[], repo: string): string[] {
  const own = new Set(repo.toLowerCase().split("/"));
  return names.filter((name) => !own.has(name.toLowerCase()));
}

/**
 * Where the names occur in `text`, as whole words and ignoring case. A camelCase, `_` or `-` join is a word break,
 * so "acme" is found in "acmeClient" and "acme_x" but not in "acmes".
 */
export function nameSpans(text: string, names: readonly string[]): [number, number][] {
  const spans: [number, number][] = [];
  for (const name of names) {
    for (const match of text.matchAll(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu"))) {
      const end = match.index + match[0].length;
      if (wordStart(text, match.index) && !/[\p{Ll}\p{N}]/u.test(text[end] ?? " ")) spans.push([match.index, end]);
    }
  }
  return spans;
}

function wordStart(text: string, at: number): boolean {
  const before = text[at - 1];
  if (before === undefined || !/[\p{L}\p{N}]/u.test(before)) return true;
  return /\p{Ll}/u.test(before) && /\p{Lu}/u.test(text[at] ?? "");
}

export function maskNames(text: string, names: readonly string[]): string {
  let out = text;
  for (const [start, end] of nameSpans(text, names)) out = out.slice(0, start) + "*".repeat(end - start) + out.slice(end);
  return out;
}

export interface ChangeScan {
  /** Where a name occurs, masked. */
  hits: string[];
  commits: number;
}

// The push publishes every commit after the base, not only the last state: the commits are read one by one, as git
// stores them and the push sends them, never as a local replace ref shows them. Raw headers, which no .mailmap
// rewrites, so the author and committer are what the commit holds; `--text`, so a binary file, or one that
// .gitattributes marks as binary, is read too; a merge is read against its first parent.
const COMMITS = "--no-replace-objects log --pretty=raw --no-show-signature --patch --text --unified=0 --inter-hunk-context=0 --no-renames --no-prefix --diff-merges=first-parent --no-color --no-ext-diff --no-textconv";

/**
 * Scans the change after `base`, commit by commit: its header (author, committer) and message, the paths it adds or
 * changes and the lines it adds. Then `texts` (the branch name, the PR's title and body), each a [label, text] pair.
 */
export function scanChange(root: string, base: string, names: readonly string[], texts: readonly [string, string | undefined][]): ChangeScan {
  const hits: string[] = [];
  const hit = (text: string, place: string): void => {
    if (nameSpans(text, names).length > 0) hits.push(place);
  };
  // A run that times out fails, so the scan denies rather than pass.
  const log = runOk("git", ["-c", "core.quotePath=false", ...COMMITS.split(" "), `${base}..HEAD`], { cwd: root, timeoutMs: 300_000 });
  // `line`: -1 in a commit's header and message, 0 in a file's header, else the number of the next added line.
  // `field`: the header line, or the header a continuation line (one that starts with a space) belongs to.
  let [commits, at, file, line, message, field] = [0, "", "", -1, 0, ""];
  const lines = log.split("\n");
  for (const [index, text] of lines.entries()) {
    if (text.startsWith("commit ")) [commits, at, line, message] = [commits + 1, `commit ${text.slice(7, 19)}`, -1, 0];
    else if (text.startsWith("diff --git ")) {
      // Without renames and prefixes the line holds the path twice: "diff --git <path> <path>". A deleted path, which
      // its next line says, is not published again.
      const both = text.slice("diff --git ".length);
      const raw = both.slice((both.length + 1) / 2);
      [file, line] = [maskNames(raw, names), 0];
      if (file !== raw && lines[index + 1]?.startsWith("deleted file mode ") !== true) hits.push(`${at} path ${file}`);
    } else if (text.startsWith("@@ ")) line = Number.parseInt(text.slice(text.indexOf(" +") + 2), 10);
    else if (line > 0 && text.startsWith("+")) hit(text, `${at} ${file} line ${line++}`);
    else if (line < 0 && text.startsWith("    ")) hit(text, `${at} message line ${++message}`);
    else if (line < 0) {
      if (!text.startsWith(" ")) field = text.split(" ")[0] ?? "";
      // A signature is Base64, where a short name could match by chance, and no one can edit it out of a commit.
      if (!field.startsWith("gpgsig")) hit(text, `${at} ${["author", "committer"].includes(field) ? field : "header"}`);
    }
  }
  for (const [label, value = ""] of texts) {
    const place = label === "branch" ? `branch ${maskNames(value, names)}` : label;
    value.split(/\r?\n/).forEach((text, index, all) => hit(text, all.length > 1 ? `${place} line ${index + 1}` : place));
  }
  return { hits, commits };
}
