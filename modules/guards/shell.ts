// Which commands of git a session is refused: those that would do what is the person's alone, or skip a git hook. They are
// read as text, so this stops a mistake and is no boundary: the host's protection of the default branch is one.

import { git } from "../../base/git.ts";
import type { ShellLine } from "../../base/module.ts";
import { isBranchName } from "../../base/profile.ts";
import { guardedKeys, SAID_DEFAULT } from "../../base/project.ts";
import { withoutSubstituted, namesLong, runs, type ShellCommand, SUBSTITUTED } from "../../base/shell-line.ts";

interface ShellAttempt {
  line: string;
  commands: ShellCommand[];
  /** Empty where HEAD is on none. */
  branch: string;
  defaultBranch: string;
}

const GIT_OPTIONS_TAKING_NEXT_WORD =
  /^(-c|-C|--git-dir|--work-tree|--namespace|--config-env|--super-prefix|--attr-source)$/;

/** Passes over, among git's own options, a word that only a command inside the line gives, as `$(…)`. */
function gitCommand(words: string[]): { options: string[]; subcommand: string; rest: string[] } {
  let index = 1;
  for (
    let word = withoutSubstituted(words[1] ?? "");
    index < words.length;
    word = withoutSubstituted(words[index] ?? "")
  ) {
    if (word !== "" && !word.startsWith("-")) break;
    index += GIT_OPTIONS_TAKING_NEXT_WORD.test(words[index] ?? "") ? 2 : 1;
  }
  return {
    options: words.slice(1, index),
    subcommand: withoutSubstituted(words[index] ?? ""),
    rest: words.slice(index + 1),
  };
}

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
 * `-n` may stand in a bundle of short options, which is read up to the letter that takes a value. A value, and what
 * comes after `--`, is no option.
 */
function commitSkipsHooks(rest: string[]): boolean {
  for (let at = 0; at < rest.length; at++) {
    const given = rest[at] ?? "";
    const word = withoutSubstituted(given);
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
 * Git leaves the plugin's hooks for another folder too, set by `core.hooksPath` among its own options or by a
 * `GIT_CONFIG_` variable anywhere in the line.
 */
function skipsHooks(subcommand: string, options: string[], rest: string[], line: string): boolean {
  if (options.some((word) => /core\.hookspath/i.test(withoutSubstituted(word))) || /\bGIT_CONFIG_/i.test(line))
    return true;
  return subcommand === "commit"
    ? commitSkipsHooks(rest)
    : rest.some((word) => NO_VERIFY.test(withoutSubstituted(word)));
}

const CONFIG_LONG_VALUED = ["file", "blob", "type", "value", "url", "default", "comment"];

const FORBIDDEN_KEYS = [
  {
    key: "core.hooksPath",
    why:
      "git would leave the plugin's hooks, and with them the pre-push guard, the commit check and the secret check. " +
      "Leave it as it is; where the project needs hooks of its own, ask the person, and `honsha init --hooks integrate` " +
      "keeps them beside the plugin's.",
  },
  {
    key: SAID_DEFAULT,
    why:
      "it is the person's word on the branch that they merge into, and every change is held to it. Ask them which " +
      "branch it is, and give them the line: they run it in a terminal of their own.",
  },
];

/**
 * A key is set where a value follows its name, which git takes in any capitals, and no option reads or unsets it; the
 * value of an option is neither name nor value, and no option.
 */
function forbiddenKeySet(rest: string[]): (typeof FORBIDDEN_KEYS)[number] | null {
  const named: string[] = [];
  for (let at = 0; at < rest.length; at++) {
    const given = rest[at] ?? "";
    const word = withoutSubstituted(given);
    if (/^--(get|unset)/.test(word)) return null;
    if (/^-[ft]$/.test(given) || namesLong(given, CONFIG_LONG_VALUED)) at++;
    else if (!word.startsWith("-")) named.push(word);
  }
  const followed = new Set(named.slice(0, -1).map((word) => word.toLowerCase()));
  return FORBIDDEN_KEYS.find(({ key }) => followed.has(key.toLowerCase())) ?? null;
}

function pushRefusal(rest: string[], branch: string, defaultBranch: string): string | null {
  if (rest.some((word) => /^(--force.*|-[a-z]*f[a-z]*|\+.*)$/i.test(withoutSubstituted(word))))
    return "A push never rewrites what the remote holds: a forced push is the person's to make, if they want it.";
  // Where each word that is no option sends a branch: after `:`, or the whole word without one.
  const destinations = rest
    .filter((word) => word !== "" && !withoutSubstituted(word).startsWith("-"))
    .map((word) => word.replace(/^.*:/, ""));
  // `HEAD` and `@`, with no `:`, send the branch that the folder is on to its own name.
  const named = new Set([
    defaultBranch,
    `refs/heads/${defaultBranch}`,
    ...(branch === defaultBranch ? ["HEAD", "@"] : []),
  ]);
  // What a command inside the push gives is not known here: on the default branch it may be that one.
  const unsaid = destinations.length <= 1 || destinations.some((each) => each.includes(SUBSTITUTED));
  const toDefault =
    destinations.some((each) => named.has(withoutSubstituted(each))) || (branch === defaultBranch && unsaid);
  return toDefault ? `Only the person moves ${defaultBranch}: you never push to it.` : null;
}

/**
 * A `checkout` of a path, or of more words than one with no new branch, restores files. One word may be a file's name
 * too, and is taken for a branch.
 */
function leavesBranch(subcommand: string, options: string[], rest: string[]): boolean {
  if (options.some((option) => option.includes(SUBSTITUTED) || /^(-C|--git-dir|--work-tree)/.test(option)))
    return false;
  const named = rest.filter((word) => word === "-" || !withoutSubstituted(word).startsWith("-"));
  if (subcommand === "switch" || rest.some((word) => /^(-[bB]|--orphan)/.test(word))) return named.length > 0;
  return named.length === 1 && !rest.includes("--") && !/^\.{0,2}\/|^\.|\/$/.test(named[0] ?? "");
}

/**
 * Those that are judged by the branch that they run on, or that change it: for a line with none of them git is not
 * asked for the branch.
 */
const ON_BRANCH = new Set(["push", "merge", "switch", "checkout"]);

export function gitRefusal({ line, commands, branch, defaultBranch }: ShellAttempt): string | null {
  // Whether a command may be on the default branch: it is taken to be until it is certain that the line has left it.
  let onDefault = branch === defaultBranch;
  for (const { words, certain } of commands) {
    if (!runs(words, "git")) continue;
    const { options, subcommand, rest } = gitCommand(words);
    const written = new Set(rest.map(withoutSubstituted));
    const skipped = SKIPPED_HOOKS.get(subcommand);
    if (skipped !== undefined && skipsHooks(subcommand, options, rest, line)) return skipped;
    const forbidden = subcommand === "config" ? forbiddenKeySet(rest) : null;
    if (forbidden !== null) return `\`${forbidden.key}\` is never set from here: ${forbidden.why}`;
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

export function refused({ root, folder, line, commands }: ShellLine): string | null {
  const { defaultBranch: own } = guardedKeys(root);
  // Each command of a session waits for the guard, and for each git that the guard starts.
  if (!commands.some(turnsOnBranch)) return gitRefusal({ line, commands, branch: "", defaultBranch: own });
  // The default branch of each remote is guarded beside the profile's: a profile that names another does not move the
  // guard off the one that the person merges into.
  const ofRemotes = git(root, "for-each-ref", "--format=%(symref:lstrip=3)", "refs/remotes/*/HEAD") ?? "";
  const guarded = new Set([own, ...ofRemotes.split(/\r?\n/).filter(isBranchName)]);
  // In a worktree the session's folder may be on another branch than the root. Git starts in the root and is sent to
  // the folder, since one that is gone then gives no branch, and not an error.
  const branch = git(root, "-C", folder, "branch", "--show-current") ?? "";
  for (const defaultBranch of guarded) {
    const why = gitRefusal({ line, commands, branch, defaultBranch });
    if (why !== null) return why;
  }
  return null;
}
