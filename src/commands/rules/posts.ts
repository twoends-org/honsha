// What a session posts by hand to a public repository's issues and PRs (`gh issue create`, `gh pr comment`, the API's
// fields) goes through the names scan first (lib/names.ts), as `pr`'s push does (design §15). The text is what the
// command line holds, heredocs included, and the files it names for a body or a field. A text the hook cannot see, from
// a command substitution or from standard input without a heredoc, is refused: a check that cannot decide denies. Like
// the deny rules, it reads the command a session writes, so a script that posts gets past it, and so does a
// substitution in backticks, which Markdown in a body uses too.
import { readFileSync } from "node:fs";
import path from "node:path";
import { isPublicRepo, originRepo, type GhRunner } from "../../lib/gh.ts";
import { hostNames, nameSpans, withoutRepo } from "../../lib/names.ts";
import { deny } from "./hook.ts";

// A gh command that writes to an issue or a PR, or an API call that sends fields.
const WRITES = String.raw`(?:issue|pr)\s+(?:create|comment|edit|review|close|reopen)\b`;
const SENDS = String.raw`api\b.*\s(?:-f|-F|--field|--raw-field|--input)\b`;
const POST = new RegExp(String.raw`\bgh\s+(?:${WRITES}|${SENDS})`, "s");
// The value after a flag that names a file: a body file, the API's input, or a field `key=@file`.
const FILE_FLAG = /\s(?:--body-file|--input|-F|--field)(?:\s+|=)("[^"]*"|'[^']*'|\S+)/g;
const REPO_FLAG = /\s(?:-R|--repo)(?:\s+|=)["']?(?:(?:https:\/\/)?github\.com\/)?([\w.-]+\/[\w.-]+)/g;
const API_REPO = /\brepos\/([\w.-]+\/[\w.-]+)/g;
// A heredoc whose delimiter is quoted, to the end of the command: the shell expands nothing in it.
const QUOTED_HEREDOC = /<<-?\s*(['"])\w+\1[\s\S]*$/;
const CANNOT_SEE = "Honsha scans a post for personal names, and cannot see a text from";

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
  if (/\$\(|<\(/.test(command.replace(QUOTED_HEREDOC, "")))
    return deny(`${CANNOT_SEE} a command substitution: write the text in a file and pass the file.`);
  const named = [...command.matchAll(REPO_FLAG), ...command.matchAll(API_REPO)].map((match) => match[1] ?? "");
  const repos = named.length > 0 ? [...new Set(named)] : [originRepo(root)];
  // A GraphQL mutation names no repository: where it writes cannot be told, so it is scanned as public.
  const unknown = named.length === 0 && /\bmutation\b/.test(command);
  const visible = await Promise.all(repos.map((repo) => isPublicRepo(gh, repo)));
  if (!unknown && !visible.includes(true)) return undefined;
  const names = repos.reduce((list, repo) => withoutRepo(list, repo), await hostNames(gh, namesDir));
  const hits = places("command line", command, names);
  for (const file of postedFiles(command)) {
    if (file === "-" && !command.includes("<<"))
      return deny(`${CANNOT_SEE} standard input without a heredoc: write the text in a file and pass the file.`);
    if (file !== "-") hits.push(...places(`file ${file}`, readFileSync(path.resolve(cwd, file), "utf8"), names));
  }
  if (hits.length === 0) return undefined;
  return deny(
    `${repos.join(", ")} ${unknown ? "may be public" : "is public"}, and ${hits.length} places of this post hold a ` +
      `personal name (not printed here):\n  ${hits.join("\n  ")}\nRemove each one and post again. A hit that is a ` +
      "common word, because a repository is named like one, is the person's to drop with a `!word` line in names.txt.",
  );
}

/** The files the command posts from, as written: `-` is standard input. */
function postedFiles(command: string): string[] {
  return [...command.matchAll(FILE_FLAG)].flatMap((match) => {
    const value = (match[1] ?? "").replace(/^(["'])(.*)\1$/s, "$2");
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
