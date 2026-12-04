// `honsha names [--list]`: scans the change in the repository it runs in for personal names (lib/names.ts): each of
// its commits (author, committer, message, the paths it adds or changes and the lines it adds), the branch name and,
// in CI, the PR's title and body.
//
// `honsha pr` runs the same scan before it pushes to a public repository. The kit's workflow `names` runs this
// command as a backstop, with the default branch's code and the change as data; there the list, the PR and the
// commits' base come from the environment and the event. `--list` prints the host's list, for the person to store as
// that workflow's environment secret, and records the print in the host folder: `doctor` then reports when the
// stored list is behind the host's (lib/names.ts, ciListBehind).
import { CliError, EXIT } from "../lib/errors.ts";
import { parseCommandArgs } from "../lib/command.ts";
import { currentBranch, mergeBase, repoRoot } from "../lib/git.ts";
import { originRepo, realIO, type GitHubIO } from "../lib/gh.ts";
import { isRecord, readJsonFileIfExists } from "../lib/json.ts";
import { ciNames, hostNames, recordPrinted, scanChange, withoutRepo } from "../lib/names.ts";
import { hostDir } from "../lib/paths.ts";

export const summary = "Scans the change for personal names; --list prints this host's list of names.";

const USAGE = "usage: honsha names [--list]";

export async function run(args: string[]): Promise<number> {
  const { values } = parseCommandArgs({ args, options: { list: { type: "boolean" } } }, USAGE);
  if (values.list === true) {
    const list = await hostNames(realIO.gh, hostDir());
    await recordPrinted(realIO.gh, hostDir(), list);
    realIO.write(`${list.join("\n")}\n`);
    return EXIT.ok;
  }
  return names(process.cwd(), process.env, realIO, hostDir());
}

type PullRequest = { title: string | undefined; body: string | undefined; branch: string | undefined; base: string };

export async function names(cwd: string, env: NodeJS.ProcessEnv, io: GitHubIO, namesDir: string): Promise<number> {
  const root = repoRoot(cwd);
  const ci = env["CI"] === "true";
  const pr = ci ? eventPullRequest(env) : undefined;
  const repo = ci ? env["GITHUB_REPOSITORY"] : originRepo(root);
  if (repo === undefined || repo === "") throw new CliError("in CI, GITHUB_REPOSITORY names the repository under scan");
  const list = withoutRepo(ci ? ciNames(env) : await hostNames(io.gh, namesDir), repo);
  const texts: [string, string | undefined][] = [
    ["branch", pr?.branch ?? currentBranch(root)],
    ["PR title", pr?.title],
    ["PR body", pr?.body],
  ];
  // The event's base is the base branch's head when the event fired: the change starts where the two meet.
  const scan = scanChange(root, pr ? mergeBase(root, pr.base) : mergeBase(root), list, texts);
  if (scan.hits.length > 0) {
    io.write(
      `honsha names: ${scan.hits.length} places hold a personal name ` +
        `(not printed here):\n  ${scan.hits.join("\n  ")}\n`,
    );
    return EXIT.failed;
  }
  io.write(`honsha names: no listed name in ${scan.commits} commits, the branch name${pr ? " or the PR" : ""}\n`);
  return EXIT.ok;
}

/** In CI the event that started the run holds the PR; a clone made by actions/checkout knows no default branch. */
function eventPullRequest(env: NodeJS.ProcessEnv): PullRequest {
  const file = env["GITHUB_EVENT_PATH"] ?? "";
  const event = file === "" ? undefined : readJsonFileIfExists(file);
  const pr = isRecord(event) ? event["pull_request"] : undefined;
  const head = isRecord(pr) && isRecord(pr["head"]) ? pr["head"] : {};
  const base = isRecord(pr) && isRecord(pr["base"]) ? pr["base"]["sha"] : undefined;
  if (!isRecord(pr) || typeof base !== "string")
    throw new CliError("in CI, names runs on a pull request event (GITHUB_EVENT_PATH)");
  return { title: text(pr["title"]), body: text(pr["body"]), branch: text(head["ref"]), base };
}

const text = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
