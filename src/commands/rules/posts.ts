// What a session posts by hand to a public repository's issues and PRs (`gh issue create`, `gh pr comment`, the API's
// fields) goes through the names scan first (lib/names.ts), as `pr`'s push does (design §15). The text is what the
// command line holds, heredocs included, and the files it names for a body or a field. A text the hook cannot see is
// refused, since a check that cannot decide denies: one the shell expands (a variable, a command substitution, outside
// single quotes and quoted heredocs), standard input without a heredoc, a file that is not a regular one of a body's
// size. So is a post whose repository the command does not say in its own words (a GraphQL mutation, a `cd` first): it
// is scanned as public. Like the deny rules, it reads the command a session writes: a script that posts gets past it.
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { isPublicRepo, originRepo, type GhRunner } from "../../lib/gh.ts";
import { hostNames, nameSpans, withoutRepo } from "../../lib/names.ts";
import { deny } from "./hook.ts";

// A gh command that writes to an issue or a PR, or an API call that sends fields.
const WRITES = String.raw`(?:issue|pr)\s+(?:create|comment|edit|review|close|reopen)\b`;
const SENDS = String.raw`api\b.*\s(?:-f|-F|--field|--raw-field|--input)\b`;
const POST = new RegExp(String.raw`\bgh\s+(?:${WRITES}|${SENDS})`, "s");
// A heredoc: its quote, its delimiter, the rest of its first line and its body, up to the delimiter's own line.
const HEREDOC = /<<-?[\t ]*(['"]?)(\w+)\1([^\n]*)\n([\s\S]*?)\n[\t ]*\2[\t ]*(?=\n|$)/g;
// What the shell expands: a parameter, a command substitution in either form.
const EXPANSION = /(?:^|[^\\])(?:\$[\w{(@*#?!$-]|`)/;
const REPO = /^(?:(?:https:\/\/)?github\.com\/)?([\w.-]+\/[\w.-]+)$/;
const ISSUE_URL = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/(?:issues|pull)\/\d+/;
const API_REPO = /^\/?repos\/([\w.-]+\/[\w.-]+)/;
// GitHub's longest issue or comment body is 65,536 characters, at most 4 bytes each.
const MAX_FILE_BYTES = 262_144;
const CANNOT_SEE = "Honsha scans a post for personal names, and cannot see";
const WRITE_IT = "write the text in a file and pass the file";

/**
 * The refusal of a post that names someone, or undefined. `root` is the project the session works in; `namesDir` the
 * host folder that holds names.txt.
 */
export async function checkPost(
  command: string,
  { cwd, root }: { cwd: string; root: string },
  { gh, namesDir }: { gh: GhRunner; namesDir: string },
): Promise<object | undefined> {
  if (!POST.test(command)) return undefined;
  const { commands, expands } = lex(command);
  if (expands) return deny(`${CANNOT_SEE} a text the shell expands (a variable, a substitution): ${WRITE_IT}.`);
  const files = postedFiles(commands.flat());
  if (files.includes("-") && !new RegExp(HEREDOC.source).test(command))
    return deny(`${CANNOT_SEE} standard input without a heredoc: ${WRITE_IT}.`);
  const destinations = commands.flatMap((words, at) =>
    POST.test(words.join(" ")) ? destination(words, commands.slice(0, at).flat(), root) : [],
  );
  const repos = [...new Set(destinations.filter((repo) => repo !== undefined))];
  const visible = await Promise.all(repos.map((repo) => isPublicRepo(gh, repo)));
  const open = repos.filter((_, at) => visible[at] === true);
  const unknown = destinations.includes(undefined);
  if (!unknown && open.length === 0) return undefined;
  // Only a public repository's own owner and name are no hit: a private one's stay on the list.
  const names = open.reduce((list, repo) => withoutRepo(list, repo), await hostNames(gh, namesDir));
  const hits = places("command line", command, names);
  for (const file of files.filter((name) => name !== "-")) {
    const full = path.resolve(cwd, file);
    const stat = statSync(full);
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES)
      return deny(`${CANNOT_SEE} ${file}: a post reads a regular file of at most ${MAX_FILE_BYTES} bytes.`);
    hits.push(...places(`file ${file}`, readFileSync(full, "utf8"), names));
  }
  if (hits.length === 0) return undefined;
  const where = unknown ? "This post may go to a public repository" : `${open.join(", ")} is public`;
  return deny(
    `${where}, and ${hits.length} places of it hold a personal name (not printed here):\n  ${hits.join("\n  ")}\n` +
      "Remove each one and post again. A hit that is a common word, because a repository is named like one, is the " +
      "person's to drop with a `!word` line in names.txt.",
  );
}

/**
 * Where a post goes: the repository its own words name, else the origin's; undefined when that cannot be told, because
 * an earlier command moved to another folder or set GH_REPO, or because it is an API call that names no repository
 * (a GraphQL query reads, and the origin decides for it).
 */
function destination(words: readonly string[], before: readonly string[], root: string): (string | undefined)[] {
  const named = targets(words);
  if (named.length > 0) return named;
  const api = words.includes("api") && (!words.includes("graphql") || /\bmutation\b/.test(words.join(" ")));
  const moved = before.some((word) => word === "cd" || word === "pushd" || word.startsWith("GH_REPO="));
  return [api || moved ? undefined : originRepo(root)];
}

/**
 * The line's commands, each as the words the shell splits it into, quotes removed, heredoc bodies aside; and whether
 * the shell expands anything in it: outside single quotes, or in the body of a heredoc whose delimiter is not quoted.
 * `;`, `&`, `|` and a new line end a command.
 */
function lex(command: string): { commands: string[][]; expands: boolean } {
  let expands = false;
  const line = command.replace(HEREDOC, (...[, quote, tag, rest, body]: string[]) => {
    if (quote === "" && EXPANSION.test(body ?? "")) expands = true;
    return `<<${tag ?? ""}${rest ?? ""}`;
  });
  const commands: string[][] = [];
  let words: string[] = [];
  let [word, quote, open] = ["", "", false];
  for (let at = 0; at <= line.length; at += 1) {
    const char = at < line.length ? line.charAt(at) : "\n";
    if (quote === "" && /\s|[;&|]/.test(char)) {
      if (open) words.push(word);
      [word, open] = ["", false];
      if (/[\n;&|]/.test(char) && words.length > 0) {
        commands.push(words);
        words = [];
      }
    } else if (quote !== "'" && char === "\\") {
      [word, open, at] = [word + line.charAt(at + 1), true, at + 1];
    } else if (char === quote || (quote === "" && (char === "'" || char === '"'))) {
      [quote, open] = [quote === "" ? char : "", true];
    } else {
      if (quote !== "'" && EXPANSION.test(` ${line.slice(at, at + 2)}`)) expands = true;
      if (quote === "" && line.startsWith("<(", at)) expands = true;
      [word, open] = [word + char, true];
    }
  }
  return { commands, expands };
}

/**
 * The repositories the command names as its target, in its own words, never in a text it posts: by flag, `GH_REPO`,
 * the API's endpoint, or an issue or PR URL that is no flag's value.
 */
function targets(words: readonly string[]): string[] {
  const api = words.indexOf("api");
  const found = words.flatMap((word, at) => {
    const before = words[at - 1] ?? "";
    if (before === "-R" || before === "--repo") return [REPO.exec(word)?.[1]];
    if (before.startsWith("-")) return [];
    if (word.startsWith("--repo=")) return [REPO.exec(word.slice(7))?.[1]];
    if (word.startsWith("GH_REPO=")) return [REPO.exec(word.slice(8))?.[1]];
    if (api !== -1 && at > api) return [API_REPO.exec(word)?.[1]];
    return [ISSUE_URL.exec(word)?.[1]];
  });
  return [...new Set(found.filter((repo) => repo !== undefined))];
}

/** The files the command posts from, as written: `-` is standard input. */
function postedFiles(words: readonly string[]): string[] {
  return words.flatMap((word, at) => {
    const flag = /^(--body-file|--input|-F|--field)(?:=(.*))?$/s.exec(word);
    if (flag === null) return [];
    const value = flag[2] ?? words[at + 1] ?? "";
    if (!value.includes("=")) return [value];
    const field = value.slice(value.indexOf("=") + 1);
    return field.startsWith("@") ? [field.slice(1)] : [];
  });
}

/** Where the names occur in `text`, by line. */
function places(label: string, text: string, names: readonly string[]): string[] {
  const lines = text.split(/\r?\n/);
  return lines.flatMap((line, at) =>
    nameSpans(line, names).length > 0 ? [lines.length > 1 ? `${label} line ${at + 1}` : label] : [],
  );
}
