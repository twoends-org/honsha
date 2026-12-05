// `honsha post <owner/repo> --title <title> --body-file <file>` opens an issue; `honsha post <owner/repo>#<n>
// --body-file <file>` comments on an issue or a PR. In a public repository it scans the title and the body for personal
// names first (lib/names.ts), as `pr` does, and refuses on a hit or without a list. The kit's rules deny posting by
// hand (host/permissions.ts).
import { readFileSync } from "node:fs";
import { parseCommandArgs } from "../lib/command.ts";
import { CliError, EXIT, usageError } from "../lib/errors.ts";
import { ghOk, isPublicRepo, realIO, type GitHubIO } from "../lib/gh.ts";
import { hostNames, nameSpans, withoutRepo } from "../lib/names.ts";
import { hostDir } from "../lib/paths.ts";
import { quoted } from "../lib/quoted.ts";

export const summary = "Opens an issue, or comments on one or on a PR, after a names scan in a public repository.";

const USAGE = "usage: honsha post <owner/repo>[#<n>] [--title <title>] --body-file <file>   (- reads standard input)";
const TARGET = /^([\w.-]+\/[\w.-]+)(?:#(\d{1,9}))?$/;

export async function run(args: string[]): Promise<number> {
  const options = { title: { type: "string" }, "body-file": { type: "string" } } as const;
  const { values, positionals } = parseCommandArgs({ args, options, allowPositionals: true }, USAGE);
  const target = positionals.length === 1 ? TARGET.exec(positionals[0] ?? "") : null;
  const file = values["body-file"];
  if (target?.[1] === undefined || file === undefined) throw usageError(USAGE);
  let body: string;
  try {
    body = readFileSync(file === "-" ? 0 : file, "utf8");
  } catch (error) {
    throw new CliError(`cannot read ${quoted(file)}: ${quoted(error)}`);
  }
  return post({ repo: target[1], number: target[2], title: values.title, body }, realIO);
}

/** A new issue has a title; a comment has the number of its issue or PR. */
interface Post {
  repo: string;
  number?: string | undefined;
  title?: string | undefined;
  body: string;
}

/** `namesDir`: the host folder that holds names.txt. */
export async function post({ repo, number, title, body }: Post, io: GitHubIO, namesDir = hostDir()): Promise<number> {
  if ((number === undefined) === (title === undefined))
    throw usageError(`a new issue takes --title, a comment does not\n${USAGE}`);
  if (body.trim() === "") throw usageError("the body is empty");
  if (await isPublicRepo(io.gh, repo)) {
    const names = withoutRepo(await hostNames(io.gh, namesDir), repo);
    const lines = body.split(/\r?\n/);
    const hits = [
      ...(nameSpans(title ?? "", names).length > 0 ? ["title"] : []),
      ...lines.flatMap((line, at) => (nameSpans(line, names).length > 0 ? [`body line ${at + 1}`] : [])),
    ];
    if (hits.length > 0)
      throw new CliError(
        `${repo} is public, and ${hits.length} places of the post hold a personal name (not printed here):\n  ` +
          `${hits.join("\n  ")}\nRemove each one and post again. A hit that is a common word, because a repository ` +
          "is named like one, is the person's to drop with a `!word` line in names.txt.",
      );
  }
  const endpoint = number === undefined ? `repos/${repo}/issues` : `repos/${repo}/issues/${number}/comments`;
  const fields = number === undefined ? { title, body } : { body };
  const args = ["api", "--method", "POST", endpoint, "--input", "-", "--jq", ".html_url"];
  io.write(`honsha post: ${(await ghOk(io.gh, args, JSON.stringify(fields))).trim()}\n`);
  return EXIT.ok;
}
