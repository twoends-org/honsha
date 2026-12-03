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
import { runSync } from "./exec.ts";
import { changedFiles } from "./git.ts";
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
  files: number;
  commits: number;
}

/**
 * Scans the change after `base`: the paths and contents of the files it adds or changes, its commit messages, and
 * `texts` (the branch name, the PR's title and body), each a [label, text] pair.
 */
export function scanChange(root: string, base: string, names: readonly string[], texts: readonly [string, string | undefined][]): ChangeScan {
  const hits: string[] = [];
  const scan = (label: string, text: string): void => {
    text.split(/\r?\n/).forEach((line, index, lines) => {
      if (nameSpans(line, names).length > 0) hits.push(lines.length > 1 ? `${label} line ${index + 1}` : label);
    });
  };
  const files = changedFiles(root, base)
    .filter(({ status }) => status !== "D")
    .map((file) => file.path);
  for (const file of files) {
    const label = maskNames(file, names);
    if (label !== file) hits.push(`path ${label}`);
    const bytes = readFileSync(path.join(root, file));
    if (!bytes.includes(0)) scan(label, bytes.toString("utf8"));
  }
  const log = runSync("git", ["log", "--format=%H%x1f%B%x1e", `${base}..HEAD`], { cwd: root });
  if (log.code !== 0) throw new CliError(`cannot read the change's commits after ${base}: ${log.stderr.trim()}`);
  const commits = log.stdout.split("\x1e").filter((record) => record.trim() !== "");
  for (const record of commits) {
    const [sha = "", message = ""] = record.replace(/^\s+/, "").split("\x1f");
    scan(`commit ${sha.slice(0, 12)} message`, message.trim());
  }
  for (const [label, text] of texts) {
    if (text !== undefined && text !== "") scan(label === "branch" ? `branch ${maskNames(text, names)}` : label, text);
  }
  return { hits, files: files.length, commits: commits.length };
}
