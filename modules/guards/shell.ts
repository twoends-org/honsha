// Which commands of git a session is refused: those that would do what is the person's alone, or skip a git hook. They are
// read as text, so this stops a mistake and is no boundary: the host's protection of the default branch is one.

import { git } from "../../base/git.ts";
import type { ShellLine } from "../../base/module.ts";
import { isBranchName } from "../../base/profile.ts";
import { guardedKeys } from "../../base/project.ts";
import { literal, namesLong, runs, type ShellCommand, SUBSTITUTED } from "../../base/shell-line.ts";

interface ShellAttempt {
  /** The line that the session is about to give to `sh`, and its commands. */
  line: string;
  commands: ShellCommand[];
  /** The current branch, empty where HEAD is on none. */
  branch: string;
  defaultBranch: string;
}

/** git's own options that take their value as the next word. */
const GIT_VALUED = /^(-c|-C|--git-dir|--work-tree|--namespace|--config-env|--super-prefix|--attr-source)$/;

/**
 * What a command of git holds: git's own options with their values, the subcommand as it is written, and its
 * arguments. A word that a command inside the line gives alone is passed over among the options, as before a
 * command's name.
 */
function gitCommand(words: string[]): { options: string[]; subcommand: string; rest: string[] } {
  let index = 1;
  for (let word = literal(words[1] ?? ""); index < words.length; word = literal(words[index] ?? "")) {
    if (word !== "" && !word.startsWith("-")) break;
    index += GIT_VALUED.test(words[index] ?? "") ? 2 : 1;
  }
  return { options: words.slice(1, index), subcommand: literal(words[index] ?? ""), rest: words.slice(index + 1) };
}

/** What a commit, a merge and a push are told where they would skip the plugin's git hooks, with what to do instead. */
const SKIPPED_HOOKS = new Map([
  [
    "push",
    "A push never skips the pre-push guard: push without `--no-verify`, and with no `core.hooksPath` or `GIT_CONFIG_` " +
      "variable in the line; where the guard refuses, do what it says.",
  ],
  [
    "commit",
    "A commit never skips the commit check and the secret check: commit without `--no-verify` or `-n`, and with no " +
      "`core.hooksPath` or `GIT_CONFIG_` variable in the line; where a check refuses, fix what it names and commit again.",
  ],
  [
    "merge",
    "A merge never skips the commit check: merge without `--no-verify`, and with no `core.hooksPath` or `GIT_CONFIG_` " +
      "variable in the line; where the check refuses, fix the message and merge again.",
  ],
]);

/** The option that skips git's hooks, and the abbreviations that git takes for it alone: not `--no-verify-signatures`. */
const NO_VERIFY = /^--no-veri(fy?)?$/;

/** The short options of `git commit` that take a value: the rest of their word, or the next word where none is left. `-u` and `-S` take the rest alone. */
const COMMIT_SHORT_VALUED = /[mFcCtUuS]/;

/** The long options of `git commit` that take the next word as their value, where no `=` gives it. */
const COMMIT_LONG_VALUED = [
  "message",
  "file",
  "author",
  "date",
  "reedit-message",
  "reuse-message",
  "fixup",
  "squash",
  "trailer",
  "template",
  "cleanup",
  "pathspec-from-file",
  "unified",
  "inter-hunk-context",
];

/**
 * Whether the arguments of `git commit`, as the line gives them, skip its hooks: `--no-verify`, or `-n` alone or in a
 * bundle of short options, which is read up to the letter that takes a value. A value, and what comes after `--`, is
 * no option.
 */
function commitSkipsHooks(rest: string[]): boolean {
  for (let at = 0; at < rest.length; at++) {
    const given = rest[at] ?? "";
    const word = literal(given);
    if (word === "--") return false;
    if (NO_VERIFY.test(word)) return true;
    if (namesLong(given, COMMIT_LONG_VALUED)) at++;
    else if (/^-[^-]/.test(word)) {
      const letters = given.slice(1);
      const valued = letters.search(COMMIT_SHORT_VALUED);
      if (letters.slice(0, valued === -1 ? letters.length : valued).includes("n")) return true;
      if (valued === letters.length - 1 && !/[uS]/.test(letters.charAt(valued))) at++;
    }
  }
  return false;
}

/**
 * Whether a commit, a merge or a push would skip the plugin's git hooks, from its words as the line gives them: by
 * git's option that skips them, or by another folder of hooks, set among git's own options or by a variable of git's
 * configuration anywhere in the line.
 */
function skipsHooks(subcommand: string, options: string[], rest: string[], line: string): boolean {
  if (options.some((word) => /core\.hookspath/i.test(literal(word))) || /\bGIT_CONFIG_/i.test(line)) return true;
  return subcommand === "commit" ? commitSkipsHooks(rest) : rest.some((word) => NO_VERIFY.test(literal(word)));
}

/** The long options of `git config` that take the next word as their value, where no `=` gives it, as `-f` and `-t` do. */
const CONFIG_LONG_VALUED = ["file", "blob", "type", "value", "url", "default", "comment"];

/**
 * Whether the arguments of `git config`, as the line gives them, set `core.hooksPath`, which moves git off the
 * plugin's hooks: a value follows the name, and no option reads or unsets it. The value of an option is no option,
 * and neither name nor value.
 */
function setsHooksPath(rest: string[]): boolean {
  const named: string[] = [];
  for (let at = 0; at < rest.length; at++) {
    const given = rest[at] ?? "";
    const word = literal(given);
    if (/^--(get|unset)/.test(word)) return false;
    if (/^-[ft]$/.test(given) || namesLong(given, CONFIG_LONG_VALUED)) at++;
    else if (!word.startsWith("-")) named.push(word);
  }
  const name = named.findIndex((word) => /^core\.hookspath$/i.test(word));
  return name !== -1 && name < named.length - 1;
}

/** Why a push is refused, or null, from its arguments as the line gives them: a command inside a word may stand in it. */
function pushRefusal(rest: string[], branch: string, defaultBranch: string): string | null {
  if (rest.some((word) => /^(--force.*|-[a-z]*f[a-z]*|\+.*)$/i.test(literal(word))))
    return "A push never rewrites what the remote holds: a forced push is the person's to make, if they want it.";
  // Where each word that is no option sends a branch: after `:`, or the whole word without one.
  const destinations = rest
    .filter((word) => word !== "" && !literal(word).startsWith("-"))
    .map((word) => word.replace(/^.*:/, ""));
  // `HEAD` and `@`, with no `:`, send the branch that the folder is on to its own name.
  const named = new Set([
    defaultBranch,
    `refs/heads/${defaultBranch}`,
    ...(branch === defaultBranch ? ["HEAD", "@"] : []),
  ]);
  // What a command inside the push gives is not known here: on the default branch it may be that one.
  const unsaid = destinations.length <= 1 || destinations.some((each) => each.includes(SUBSTITUTED));
  const toDefault = destinations.some((each) => named.has(literal(each))) || (branch === defaultBranch && unsaid);
  return toDefault ? `Only the person moves ${defaultBranch}: you never push to it.` : null;
}

/**
 * Whether a `git switch` or a `git checkout` names a branch to leave this one for, in this folder. A `checkout` of a path,
 * or of more words than one with no new branch, restores files. One word may be a file's name too, and is taken for a
 * branch.
 */
function leavesBranch(subcommand: string, options: string[], rest: string[]): boolean {
  if (options.some((option) => option.includes(SUBSTITUTED) || /^(-C|--git-dir|--work-tree)/.test(option)))
    return false;
  const named = rest.filter((word) => word === "-" || !literal(word).startsWith("-"));
  if (subcommand === "switch" || rest.some((word) => /^(-[bB]|--orphan)/.test(word))) return named.length > 0;
  return named.length === 1 && !rest.includes("--") && !/^\.{0,2}\/|^\.|\/$/.test(named[0] ?? "");
}

/**
 * The commands of git that are judged by the branch that they run on, or that change it: for a line with none of them
 * no branch is asked of git, and the guard judges none by it.
 */
const ON_BRANCH = new Set(["push", "merge", "switch", "checkout"]);

/**
 * Why a line is refused, in words for the session, or null where it may go on: it would merge into the default branch, move
 * it on the remote or rewrite what is there, or it would skip the plugin's git hooks, on a commit, a merge or a push or by
 * setting `core.hooksPath`.
 */
export function gitRefusal({ line, commands, branch, defaultBranch }: ShellAttempt): string | null {
  // Whether a command may be on the default branch: it is taken to be until it is certain that the line has left it.
  let onDefault = branch === defaultBranch;
  for (const { words, certain } of commands) {
    if (!runs(words, "git")) continue;
    const { options, subcommand, rest } = gitCommand(words);
    const written = new Set(rest.map(literal));
    const skipped = SKIPPED_HOOKS.get(subcommand);
    if (skipped !== undefined && skipsHooks(subcommand, options, rest, line)) return skipped;
    if (subcommand === "config" && setsHooksPath(rest)) {
      return (
        "`core.hooksPath` is never set from here: git would leave the plugin's hooks, and with them the pre-push " +
        "guard, the commit check and the secret check. Leave it as it is; where the project needs hooks of its own, " +
        "ask the person, and `honsha init --hooks integrate` keeps them beside the plugin's."
      );
    }
    if (!ON_BRANCH.has(subcommand)) continue;
    if (subcommand === "push") {
      const refusal = pushRefusal(rest, onDefault ? defaultBranch : branch, defaultBranch);
      if (refusal !== null) return refusal;
    }
    if (subcommand === "merge" && onDefault && !written.has("--abort"))
      return `The person merges into ${defaultBranch}: you never do.`;
    if (subcommand === "switch" || subcommand === "checkout")
      onDefault = written.has(defaultBranch) || (onDefault && !(certain && leavesBranch(subcommand, options, rest)));
  }
  return null;
}

const turnsOnBranch = ({ words }: ShellCommand): boolean =>
  runs(words, "git") && ON_BRANCH.has(gitCommand(words).subcommand);

/** Why a line that a session runs in a folder of the project is refused there, or null where it may go on. */
export function refused({ root, folder, line, commands }: ShellLine): string | null {
  const { defaultBranch: own } = guardedKeys(root);
  // Each command of a session waits for the guard, and for each git that the guard starts.
  if (!commands.some(turnsOnBranch)) return gitRefusal({ line, commands, branch: "", defaultBranch: own });
  // The guard stands on the profile's default branch and on the one that each remote names as its own, where git
  // knows it: a profile that names another branch does not move the guard off the one that the person merges into.
  const ofRemotes = git(root, "for-each-ref", "--format=%(symref:lstrip=3)", "refs/remotes/*/HEAD") ?? "";
  const guarded = new Set([own, ...ofRemotes.split(/\r?\n/).filter(isBranchName)]);
  // The line runs in the session's folder, on the branch of the worktree there, which may be another than the root's.
  // Git starts in the root, which is there, and is sent to the folder: one that is gone gives no branch, not an error.
  const branch = git(root, "-C", folder, "branch", "--show-current") ?? "";
  for (const defaultBranch of guarded) {
    const why = gitRefusal({ line, commands, branch, defaultBranch });
    if (why !== null) return why;
  }
  return null;
}
