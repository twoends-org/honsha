// The contract of a module: what it can give, each kind asked for by whoever uses it through `registry.ts`. A module
// never imports another: what it needs of the others it asks for by kind, and it works where none gives it. A module
// declares here and loads its code only when it is called, since a hook runs at every action of a session. This file
// holds types alone.

import type { Base } from "./change.ts";
import type { Severity } from "./findings.ts";
import type { GitHook } from "./git-hooks.ts";
import type { Key } from "./profile.ts";
import type { Log, Project } from "./project.ts";
import type { Tool } from "./tools.ts";
import type { ShellCommand } from "./shell-line.ts";
import type { Line } from "./report.ts";

export interface Command {
  /** Its first word, or its first two: `review record`. */
  name: string;
  /** What follows the name, as `<slug> --lane quick|standard|planned`; empty for a command that takes nothing. */
  takes: string;
  summary: string;
  /** True of one that is the person's alone to run: it is refused in a session, whichever module is on (`base/cli.ts`). */
  persons?: true;
  /** `folder` is where the command runs. A command whose `takes` is empty is never run with an argument. */
  run(args: string[], folder: string, log: Log): void;
}

/** A text of the plugin's written practice. */
export interface Card {
  /** The word after `honsha topics`. */
  name: string;
  /** Its file, as an absolute path. */
  file: string;
  /**
   * `start`: every session receives it as it starts, and every reviewer: it is short. `index`: `honsha topics` prints
   * it. `card`: a session asks for it by its name, and `readers` hold a change or a project against it.
   */
  use: "start" | "index" | "card";
  /** The agents that receive it in their pack, or `all`. */
  readers: string[] | "all";
}

/** The change that is judged: the commits from its base to its head. */
export interface Change {
  /** What it is called, which is the name of its folder in the plugin's state too. */
  name: string;
  /** The commit that it is read from. */
  base: string;
  /** The branch that the base was taken on, as `main` or `origin/main`. */
  baseBranch: string;
  /** The files that hold the author's account of the change: no reviewer reads them, and no gate measures them. */
  account: string[];
}

/** What the person asked of a change, which its review reads it against. */
export interface Asked {
  change: Change;
  /** By heading, as `Acceptance criteria`. */
  sections: [string, string][];
  /** The lines that hold the numbered criteria; none where nothing was numbered. */
  criteria: string[];
  /** What is asked now and was not when the person approved it, or null. */
  since: { commit: string; changes: string[] } | null;
  /** Why every reviewer reads the change whatever it touches, or null. */
  readByAll: string | null;
  /** Where the change is of the kind that no one reviews, why, and what to do where it calls for a review; or null. */
  unreviewed: { why: string; otherwise: string } | null;
}

/** The change that is open where the project is, by what costs no reading of it. */
export interface OpenChange {
  name: string;
  /** The files that hold the author's account of it, as `Change.account`. */
  account: string[];
  /** Whether it is ended already: nothing more goes in it. */
  ended: boolean;
}

/** A change that a command of the plugin makes by itself, as the reports of an assessment are. */
export interface OwnChange extends OpenChange {
  /** Writes down what it changed and what it leaves, and commits these files. */
  commit(files: string[], message: string, account: { changed: string[]; left: string[] }): void;
  /** What the session does once it is committed, as "run `honsha work check`, and do what its last lines say". */
  next: string;
}

/** The one module that says how a change begins and ends, where a project has one: `keeper.ts` stands for it elsewhere. */
export interface Keeper {
  /** The change that is open, or null where none is. It throws where what says so cannot be read. */
  open(project: Project): OpenChange | null;
  /** Of the change that is open, or null where nobody wrote down what was asked. It throws where none is open. */
  asked(project: Project, log: Log): Asked | null;
  /** The open change that a command made under this name, or null where none is open; it throws where another is. */
  ownOpen(project: Project, slug: string): OwnChange | null;
  /** Whether the change that is open is one that a command made under this name. */
  isOwn(project: Project, slug: string): boolean;
  own(project: Project, about: { slug: string; title: string; intent: string[] }, now: Date, log: Log): OwnChange;
  /** Where the change that HEAD holds begins: every command that reads it reads it from there. */
  start(project: Project): Base;
  /** How a change is opened, as a sentence. */
  begins: string;
  /** What the session does once the review passed, as a sentence, or null where the review says it. */
  passed: string | null;
  /** How whoever corrects a thing later goes about it, as "a work of its own". */
  elsewhere: string;
}

/** How a gate ended on a change. */
export interface Passed {
  /** Said to whoever runs the command; empty where the gate said it itself as it ran. */
  line: string;
  /** Why the change stops here, or null. */
  problem: string | null;
  /** What the reviewers are told, one line each. */
  packed: string[];
  /** What it proves, as items for whoever records the change, without the hyphen. */
  proves: string[];
}

/**
 * What a change passes before it ends. It passes it before anyone reads the change too, or while its reviewers read
 * where the gate says so by `meanwhile`.
 */
export interface Gate {
  name: string;
  /** They run in this order: one that costs little and stops a change whatever else holds comes first. */
  order: number;
  /**
   * Of a gate that takes long, and so runs while the reviewers read: what it holds the change to, one line each, for
   * them to be told. It throws where the profile or the project keeps the gate from running, before a reviewer is started.
   */
  meanwhile?(project: Project): string[];
  /** Null where it has nothing to look at in this change. `changed` are the files as git names them. */
  run(project: Project, change: Change, changed: string[], log: Log): Passed | null;
}

/** An agent of the plugin that reads a change with a fresh context. */
export interface Reviewer {
  /** The agent's name, without the plugin's. */
  agent: string;
  /** Whether it reads every change that is reviewed. */
  always: boolean;
  /** What of these files calls for it, one line each, whoever asked for the change. Only where it is not `always`. */
  reasons(project: Project, changed: string[]): string[];
  /** What a round that it reads is said to be read for: "security". */
  what: string;
  /** Whether what it leaves open is kept off a repository that anyone may read. */
  confidential: boolean;
}

/** An agent of the plugin that reads the whole project. */
export interface Assessor {
  agent: string;
  /** What it assesses, as `security`: the word of the command, and of the report. */
  kind: string;
  /** What it assesses, in words: "its security". */
  what: string;
  /** The report's place, from the project's root. */
  report: string;
  /** The title of its report. */
  title: string;
  /** The sections that its answer must hold. */
  headings: string[];
  /** For how many days its report is current, by the profile: 0 where the project asks for none. */
  days(project: Project): number;
  /** Runs what the assessor cannot, and gives what it said, one line each. `folder` is where it may keep files. */
  measure(project: Project, folder: string): Measured;
  /** The parts of its pack that are its own, as lines of Markdown. */
  pack(project: Project, tracked: string[]): string[];
  confidential: boolean;
  /**
   * The heading of the section of its answer that no commit holds, whoever reads the repository: it is kept with the whole
   * report on the machine, and the person is told of it.
   */
  unsaid?: string;
}

export interface Measured {
  /** For the report and for whoever runs the command, one line each. */
  said: string[];
  /** For the pack, as lines of Markdown. */
  pack: string[];
  /** For whoever runs the command, or null. */
  tell: string | null;
}

/** What a host answered: one of the values, or why it is not known, on one line. */
export type Said<Value extends string> = Value | { unknown: string };

/**
 * Why a host did not do what it was asked: it does not offer it to this repository, by its plan or because it has no such
 * thing, and there is nothing to try again; or another reason.
 */
export type NotDone = { refused: string } | Unknown;

/**
 * What is not known. Where the host keeps it from the account that asked, `shownTo` says to whom it shows it: to whoever
 * administers the repository, to others alone, or to nobody by the way that the plugin asks. A host that failed has none:
 * another try may tell.
 */
export type Unknown = { unknown: string; shownTo?: "administrators" | "others" | "nobody" };

/** A setting of one repository on its host, which is as the plugin wants it or is not. */
export interface Setting {
  /** Whether it is so, by this rule or by a stricter one. */
  read(): "yes" | "no" | NotDone;
  /**
   * Has the host make it so, loosens nothing that is there, and takes out nobody whom a rule lets pass. Null where the host took it: whether it is so then, a
   * new `read` says.
   */
  write(): NotDone | null;
}

/** A setting that is a rule of the default branch, which a host may let some pass. */
export interface Rule extends Setting {
  /**
   * Whom the host lets pass it, and none where it holds everyone: each on one line, in the module's own words and never
   * in the host's, where a name is whatever someone chose. One who passes it by a pull request alone is not among them:
   * the merge is the person's, and what the rule stops is a push.
   */
  passing(): string[] | Unknown;
}

/** The settings that the plugin knows how to want of a host. One that a host does not have is refused there. */
export interface Settings {
  /** A pull request is merged by a squash alone, and the commit takes its title. */
  squash: Setting;
  /** A branch is deleted once its pull request is merged. */
  deletion: Setting;
  /** The default branch is neither deleted nor rewritten. */
  history: Rule;
  /** Nothing goes into the default branch but by a pull request. */
  pullRequest: Rule;
  /** The host warns of a vulnerability that is found in a dependency after the project took it. */
  warnings: Setting;
}

/** A known vulnerability in a dependency that the host warns of. What it holds others wrote: it is data. */
export interface Warning {
  package: string;
  /** The ecosystem of the package, as OSV names it (`npm`, `PyPI`, `crates.io`), or an empty text where that is not known. */
  ecosystem: string;
  /** The names that the databases give to it, at least one. */
  names: string[];
  gravity: Severity;
  /** The versions that correct it, and none where the host names none. */
  corrected: string[];
}

/** The questions to a host on one repository. Each is asked when it is called; a host that cannot be asked says so. */
export interface Asking {
  /** Who can read the repository: anyone, or not everyone. */
  readers(): Said<"anyone" | "some">;
  /** `branch` is the default branch, by the profile. */
  settings(branch: string): Settings;
  /**
   * What the host warns of today in the dependencies, on the default branch, but for what the person dismissed there.
   * None only where the host said so: where it gave not all of them, why it is not known. It `stands` where the host's own
   * answer says that it stays so until somebody changes something: its warnings are off, or the sign-in lacks a right.
   */
  vulnerabilities(): Warning[] | (NotDone & { stands?: true });
}

/** A change to propose on the host. `title` and `file`, which holds its text, are quoted for a shell already. */
export interface Proposal {
  /** The folder of the repository, whose `origin` says where the change goes. */
  root: string;
  base: string;
  branch: string;
  title: string;
  file: string;
}

/**
 * What is particular to the place where a repository is kept and its changes are merged. The module that gives one is
 * on where the profile's `provider` names it, and `modulesOff` does not turn it off. `docs/hosts.md` says how one is made.
 */
export interface Host {
  /** As a person calls it: "GitHub". */
  label: string;
  /** The host's own command-line program, where the module uses one. */
  program?: HostProgram;
  /** What the host calls its warnings of vulnerable dependencies. */
  warnings: string;
  /** Whether a remote's address is of this host. */
  holds(address: string): boolean;
  /** `seconds` is how long all that is asked of the host may take together, where it is not `HOST_SECONDS`. */
  asked(root: string, seconds?: number): Asking;
  /** How a session proposes a change there, as lines for it. */
  propose(change: Proposal): string[];
}

/** The command-line program of a host, with what a session may run of it where the host's module is on. */
export interface HostProgram {
  /** As a line names it: "gh". */
  name: string;
  /**
   * Why a session may not run a command of the program, word by word, and null for one that it may: those are on a list of
   * the module's, which holds what reads and what opens and works on a change, and every other is refused, one that the
   * module does not know too. Of what the program's own commands do it says what is told in words of its own: that one
   * merges, approves a change, changes the repository's settings, or touches the sign-in of the program, by another
   * account, other rights or a token that is printed. What a command inside the line gives is not in the words: a word
   * that it gives alone is empty, and an option that it goes on ends in `=`, since its value may be in it, and is not the
   * next word. A command that `xargs` starts is refused without the module, since the line does not show all its words.
   */
  refuses(words: string[]): "merges" | "approves" | "settings" | "account" | "unlisted" | null;
  /** What that list holds, in one line for a session that was refused. */
  runs(): string;
}

/** Where the review of a change stands, for whoever is to end it. */
export interface Verdict {
  /** What stands between the change and its end, one line each: none where it may end. */
  problems: string[];
  /** What to write down of the review, as Markdown lines. */
  record: string[];
  /** What it did not prove, as items for the record of what was verified, without the hyphen. */
  unproved: string[];
  /** What the person is told before the end. */
  tell: string[];
  /** Keeps the last reports where they outlive the change's folder. It throws where it cannot. */
  keep(): void;
}

/** What the record of a review says is still open. */
export interface LeftOpen {
  /** Each thing, after whose it is and the part of the report that held it: `reviewer, weak points: …`. */
  findings: string[];
  /** The kept reports that are here, where something left open is not in the record; null where the record holds it all. */
  held: string[] | null;
}

/** A line of `sh` that a session is about to run. */
export interface ShellLine {
  root: string;
  /** Where the line runs. */
  folder: string;
  line: string;
  commands: ShellCommand[];
}

/** Which commands of a program a session is refused. */
export interface ShellGuard {
  /** Its name. A line is judged where one of its commands runs it, and where they cannot be told, where the text names it. */
  program: string;
  /** Why the line is refused, or null. */
  refused(line: ShellLine): string | null;
}

/** The tools of a session that a module refuses, each with its reason, or null. */
interface Guards {
  /** `path` is the file from the project's root, with forward slashes. */
  edit?(root: string, path: string): string | null;
  /** Of the program of a host the host's own module says it, by `Host.program`. */
  shell?: ShellGuard;
}

/** Mends a file that a merge left in conflict. */
export interface Merge {
  /** Whether a file, from the project's root, is one that it mends. */
  mends(root: string, path: string): boolean;
  /** The file's text, with what is left to resolve in it or null; null where it cannot be mended. */
  mend(base: string | null, ours: string, theirs: string): { text: string; unresolved: string | null } | null;
  /** What it mended, after the file's name. */
  said: string;
}

/** A package that a file of dependencies holds. */
export interface Package {
  /** The file that names it, from the project's root, with forward slashes. */
  file: string;
  ecosystem: string;
  name: string;
  /** Empty where the file gives none. */
  version: string;
}

/** A text that a session reads and that may grow old. */
export interface Text {
  /** Where it is, from the project's root, or as a reader knows it. */
  path: string;
  text: string;
}

/** What a review of the upkeep reads: lines that open with a word, `ok` where there is nothing to look at. */
export interface UpkeepLines {
  project: Line[];
  machine: Line[];
}

export interface Module {
  /** The name of its folder, and the word that turns it off. */
  name: string;
  /** What it does, in a few words, for whoever chooses. */
  title: string;
  /** What it is competent for, one item each: the map of the modules is made of these. */
  competences: string[];
  /** What a project goes without while it is off, after "without it". */
  without: string;
  /** True of the one module that no project turns off. */
  always?: boolean;
  /** The agents that are its own, without the plugin's name. */
  agents?: string[];
  /** Its keys of the profile. They are checked while it is off too, so that no typo waits there. */
  keys?: Record<string, Key>;
  commands?: Command[];
  cards?: Card[];
  /** The programs that it runs and the plugin does not carry: the doctor says whether they are there. */
  tools?: Tool[];
  /** Its rules of every session, one sentence or two each, which the start context numbers. */
  rules?(project: Project): string[];
  /** Its lines on this project in the start context, each a list's item. They are few and short. */
  start?(project: Project, today: string): string[];
  /** Its lines of `honsha doctor`, each after a word: `ok`, `off`, `old`, `missing`, `wrong`, `unknown`. */
  doctor?: { machine?(home?: string): Line[]; project?(project: Project, today: string): Line[] };
  guards?: Guards;
  /** The pack that waits for an agent, or null. Asked of every module, whosever the agent is. */
  pack?(project: Project, agent: string): string | null;
  /** Keeps an agent's answer where it waits for one. It gives what to tell the agent where it cannot be kept. */
  answer?(project: Project, agent: string, answer: string): string | null;
  gitHooks?: GitHook[];
  gates?: Gate[];
  reviewers?: Reviewer[];
  assessors?: Assessor[];
  /** Every package that a tree's lockfiles and manifests hold, or why it is not known. `keep` is for its files. */
  packages?(tree: string, keep: string): Package[] | { why: string };
  /** The host that the module is of. */
  host?: Host;
  keeper?: Keeper;
  /** The folders where the project keeps the account of its changes: what is written there alters nothing of the project. */
  accounts?: string[];
  /** True where, while it is on, a change goes into the default branch by a pull request alone: the host is held to it. */
  pullRequests?: true;
  /** Why a session publishes no change by itself while it is on, and how one goes out then. */
  unpublished?: string;
  verdict?(project: Project, asked: Asked): Verdict;
  /** What is still open by a record that its `verdict` gave, as the lines of a file hold it. */
  leftOpen?(project: Project, record: string[]): LeftOpen;
  /** Whether the last review is complete and passed on the change as it is committed now. */
  wasRead?(project: Project): boolean;
  merges?: Merge[];
  /** What a session reads before a change begins. */
  opening?(project: Project): string[];
  /** What the session tells the person of a change that is about to end. */
  ending?(project: Project, change: OpenChange): string[];
  /** What comes after a change that ended, for the session to do or to tell. */
  after?(project: Project): string[];
  /** Its texts that a session reads and that may name what is gone. */
  texts?(project: Project): { project: Text[]; machine: Text[] };
  /** `since` is the commit that the last review of the upkeep read, or null where none did. */
  upkeep?(project: Project, since: string | null): UpkeepLines;
}
