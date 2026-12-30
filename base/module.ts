// The contract of a module, which never imports another: what it needs of the others it asks for by kind, through
// `registry.ts`, and it works where none gives it. It loads its code only when it is called, since a hook runs at every
// action of a session.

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
  /** Only the person may run it: a session is refused it, whichever module is on. */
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
   * `start` goes to every session and every reviewer, so it is short; `index` is what `honsha topics` prints; a `card`
   * is asked for by its name, and `readers` hold a change or a project against it.
   */
  use: "start" | "index" | "card";
  /** The agents that receive it in their pack, or `all`. */
  readers: string[] | "all";
}

export interface Change {
  /** Also the name of its folder in the plugin's state. */
  name: string;
  /** The commit that it is read from. */
  base: string;
  /** The branch that the base was taken on, as `main` or `origin/main`. */
  baseBranch: string;
  /** The files that hold the author's account of the change: no reviewer reads them, and no gate measures them. */
  account: string[];
}

export interface Asked {
  change: Change;
  /** By heading, as `Acceptance criteria`. */
  sections: [string, string][];
  /** The lines that hold the numbered criteria; none where nothing was numbered. */
  criteria: string[];
  /** Null where what is asked is what the person approved, or nothing was approved. */
  changedSinceApproval: { commit: string; changes: string[] } | null;
  /** Why every reviewer reads the change whatever it touches, or null. */
  readByAll: string | null;
  /** Why nobody reviews a change of this kind, and what to do where it needs a review; null where it is reviewed. */
  unreviewed: { why: string; otherwise: string } | null;
}

/** What is known of the open change without reading it. */
export interface OpenChange {
  name: string;
  /** As `Change.account`. */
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
  /** Where the change that HEAD holds begins. */
  start(project: Project): Base;
  /** How a change is opened, as a sentence. */
  begins: string;
  /** What the session does once the review passed, as a sentence, or null where the review says it. */
  oncePassed: string | null;
  /** How whoever corrects a thing later goes about it, as "a work of its own". */
  elsewhere: string;
}

export interface GateOutcome {
  /** Said to whoever runs the command; empty where the gate said it itself as it ran. */
  line: string;
  /** Why the change stops here, or null. */
  problem: string | null;
  /** What the reviewers are told, one line each. */
  packed: string[];
  /** What it proves, as items for whoever records the change, without the hyphen. */
  proves: string[];
  /** Only where a scanner read all of the change's commits for secrets. */
  readForSecrets?: true;
}

/**
 * What a change has to pass before it ends, and also before its reviewers read it, or while they do where there is a
 * `meanwhile`.
 */
export interface Gate {
  name: string;
  /** They run in this order: one that costs little and stops a change whatever else holds comes first. */
  order: number;
  /**
   * Only a gate that takes long has it, and so runs while the reviewers read: what it holds the change to, one line
   * each, for them to be told. It throws, before a reviewer is started, where the profile or the project keeps the gate
   * from running.
   */
  meanwhile?(project: Project): string[];
  /**
   * Null where it has nothing to look at in this change. `changed` are the files as git names them. Where there is a file
   * at `stopAt`, nobody waits for a gate with a `meanwhile` any more: it ends what it runs, and `Stopped` is thrown.
   */
  run(project: Project, change: Change, changed: string[], log: Log, stopAt?: string): GateOutcome | null;
}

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
  reportTitle: string;
  /** The sections that its answer must hold. */
  headings: string[];
  /** For how many days its report is current, by the profile: 0 where the project asks for none. */
  days(project: Project): number;
  /** Runs what the assessor cannot. `folder` is where it may keep files. */
  measure(project: Project, folder: string): Measured;
  /** The parts of its pack that are its own, as lines of Markdown. */
  pack(project: Project, tracked: string[]): string[];
  confidential: boolean;
  /**
   * The heading of a section that goes in no commit, whoever reads the repository: it stays in the whole report on the
   * machine, and the person is told of it.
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
 * Why a host did not do what it was asked. `refused` is where it does not offer it to this repository, by its plan or
 * at all, and there is nothing to try again.
 */
export type NotDone = { refused: string } | Unknown;

/**
 * `shownTo` is there where the host keeps the answer from the account that asked, and says who sees it: `nobody` where
 * the host does not show it at all by the way that the plugin asks. Without it the host failed, and another try may
 * tell.
 */
export type Unknown = { unknown: string; shownTo?: "administrators" | "others" | "nobody" };

/**
 * Why what a host warns of is not known. `stands` marks an answer that stays so until somebody changes something: the
 * warnings are off, or the sign-in lacks a right. It marks too that no reading of the code counts, or none of a part of
 * it, or that the readings do not go back far enough to tell, though the next one may end that.
 */
export type Missed = NotDone & { stands?: true };

/**
 * That the host's scan of the code is not on in a repository that not everybody reads, where the host sells it for such
 * a one: this is no lack, and nobody is told to turn it on.
 */
export interface NotOn {
  off: "private";
}

/** A setting of one repository on its host, which is as the plugin wants it or is not. */
export interface Setting {
  /** Whether it is so, by this rule or by a stricter one. */
  read(): "yes" | "no" | NotDone;
  /**
   * Loosens nothing that is there, and takes out nobody whom a rule lets pass. Null means that the host took it:
   * whether it is so then, only a new `read` says.
   */
  write(): NotDone | null;
}

/** A setting that is a rule of the default branch, which a host may let some pass. */
export interface Rule extends Setting {
  /**
   * Whom the host lets pass it, one line each, in the module's own words, since a name on the host is whatever someone
   * chose. One who passes it by a pull request alone is not among them: what the rule stops is a push.
   */
  passing(): string[] | Unknown;
}

/** What the plugin may want of a host. A setting that the host does not have answers `refused`. */
export interface Settings {
  /** A pull request is merged by a squash alone, and the commit takes its title. */
  squash: Setting;
  /** A branch is deleted once its pull request is merged. */
  deletion: Setting;
  /** The default branch is neither deleted nor rewritten. */
  history: Rule;
  /** Nothing goes into the default branch but by a pull request. */
  pullRequest: Rule;
  /** The default branch moves only to a commit that passed the checks that the project names. */
  checks: Rule;
  /** The host warns of a vulnerability that is found in a dependency after the project took it. */
  warnings: Setting;
}

/** A known vulnerability in a dependency that the host warns of. What it holds others wrote: it is data. */
export interface Warning {
  package: string;
  /** As OSV names it (`npm`, `PyPI`, `crates.io`), or empty where it is not known. */
  ecosystem: string;
  /** The names that the databases give to it, at least one. */
  names: string[];
  gravity: Severity;
  /** The versions that correct it, and none where the host names none. */
  corrected: string[];
}

/** What the host's own scan of the code found. What it holds others wrote: it is data. */
export interface CodeAlert {
  /** By which the host names it in this repository. */
  number: number;
  rule: string;
  /** What is wrong, in the words of the rule. */
  title: string;
  /** Null where the rule gives none for the security, as one that is of something else. */
  gravity: Severity | null;
  file: string;
  line: number;
}

/** The last pull request that was opened from one branch into another, with the last commit that it holds. */
export interface PullRequest {
  state: "open" | "merged" | "closed";
  commit: string;
}

/**
 * The questions to a host on one repository. Each is asked when it is called, and none twice, but for a setting that was
 * written; what waits for no other answer may be asked with it. A host that cannot be asked says so.
 */
export interface Asking {
  readers(): Said<"anyone" | "some">;
  /** `branch` is the default branch, by the profile, and `checks` the names that the modules give by `awaits`. */
  settings(branch: string, checks: string[]): Settings;
  /**
   * How the host's check of this name stands on a commit: `none` where it did not begin. What someone began who may not
   * write in the repository counts for nothing, wherever the host tells it apart.
   */
  check(commit: string, name: string): Said<"passed" | "failed" | "running" | "none">;
  /** `none` where the host says that none was opened from `branch`, which may be gone there since, into `base`. */
  pullRequest(branch: string, base: string): PullRequest | Said<"none">;
  /**
   * The names of the checks that failed on a commit, once none runs any more: none where nothing failed, or nothing began
   * yet. One that somebody stopped did not fail, and one that a copy of the repository began counts for nothing, wherever
   * the host tells it apart. What others wrote, as each name, is data.
   */
  failedChecks(commit: string): string[] | Said<"running">;
  /**
   * What the host warns of on the default branch, but for what the person dismissed there: an empty list only where the
   * host said so, and why it is not known where it gave not all of them.
   */
  vulnerabilities(): Warning[] | Missed;
  /**
   * As `vulnerabilities`, of the code itself: where no scan of the host's read it, or none still counts for a part of it,
   * that is why it is not known, but where `NotOn` says that it is no lack.
   */
  codeAlerts(): CodeAlert[] | Missed | NotOn;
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
 * Where a repository is kept and its changes are merged; `docs/hosts.md` says how one is made. Its module is on where
 * the profile's `provider` names it, and `modulesOff` does not turn it off.
 */
export interface Host {
  /** As a person calls it: "GitHub". */
  label: string;
  program?: HostProgram;
  /** What the host calls its warnings of vulnerable dependencies. */
  warnings: string;
  /** What the host calls its scan of the code. */
  scan: string;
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
   * Why a session may not run a command of the program, by its words: null only for one that is on the module's list,
   * so `unlisted` is also one that the module does not know. `account` is a command that touches the program's sign-in:
   * another account, other rights, a token that is printed. `follows` is one that waits for what happens on the host, for
   * which a module may have a command of the plugin's.
   * What a command inside the line gives is not in `words`: a word that it gives alone is empty, and an option that it
   * goes on ends in `=`, since its value may be in it and is not the next word. A command that `xargs` starts is
   * refused without asking here, since the line does not show all its words.
   */
  refuses(words: string[]): "merges" | "approves" | "settings" | "account" | "follows" | "unlisted" | null;
  /** What that list holds, in one line for a session that was refused. */
  runs(): string;
}

export interface Verdict {
  /** What stands between the change and its end, one line each: none where it may end. */
  problems: string[];
  /** What to write down of the review, as Markdown lines. */
  record: string[];
  /** What it did not prove, as items for the record of what was verified, without the hyphen. */
  unproved: string[];
  /** What the person is told before the end. */
  tell: string[];
  /** Whether `record` holds what a confidential reviewer found, in its words. */
  confidential: boolean;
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

export interface ShellGuard {
  /**
   * A line is judged where one of its commands runs this program, or, where its commands cannot be told apart, where
   * its text names it.
   */
  program: string;
  /** Why the line is refused, or null. */
  refused(line: ShellLine): string | null;
}

/** What a module refuses a session, by tool: each gives the reason, or null. */
interface Guards {
  /** `path` is the file from the project's root, with forward slashes. */
  edit?(root: string, path: string): string | null;
  /** Not for the program of a host, whose module says it by `Host.program`. */
  shell?: ShellGuard;
}

export interface ConflictMender {
  /** Whether a file, from the project's root, is one that it mends. */
  mends(root: string, path: string): boolean;
  /** The file's text, with what is left to resolve in it or null; null where it cannot be mended. */
  mend(base: string | null, ours: string, theirs: string): { text: string; unresolved: string | null } | null;
  /** What it mended, after the file's name. */
  said: string;
}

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
  /** One item each: the map of the modules is made of these. */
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
  doctor?: {
    machine?(home?: string): Line[];
    /** Where `asksHost` is false nothing is asked of the host, and a line that needs its answer says so. */
    project?(project: Project, today: string, asksHost: boolean): Line[];
  };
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
  host?: Host;
  keeper?: Keeper;
  /**
   * The folders of `docs/` that are its own in a project, as `docs/work`: its `accounts` and those of the reports of its
   * `assessors` are among them.
   */
  documents?: string[];
  /**
   * Those of its `documents` where the project keeps the account of its changes: what is written there alters nothing of
   * the project.
   */
  accounts?: string[];
  /** True where, while it is on, a change goes into the default branch by a pull request alone: the host is held to it. */
  pullRequests?: true;
  /** The host's checks that a commit passes before the default branch moves to it, by name: the host is held to them. */
  awaits?(project: Project): string[];
  /** Why a session publishes no change by itself while it is on, and how one goes out then. */
  unpublished?: string;
  verdict?(project: Project, asked: Asked): Verdict;
  /** What is still open by a record that its `verdict` gave, as the lines of a file hold it. */
  leftOpen?(project: Project, record: string[]): LeftOpen;
  /** Whether the last review is complete and passed on the change as it is committed now. */
  wasRead?(project: Project): boolean;
  merges?: ConflictMender[];
  /** What a session reads before a change begins. */
  opening?(project: Project): string[];
  /** The command by which a session follows on the host a change that waits for the person's merge. */
  follows?: string;
  /** What the session tells the person of a change that is about to end. */
  ending?(project: Project, change: OpenChange): string[];
  /** What comes after a change that ended, for the session to do or to tell. */
  after?(project: Project): string[];
  /** Its texts that a session reads and that may name what is gone. */
  texts?(project: Project): { project: Text[]; machine: Text[] };
  /** `since` is the commit that the last review of the upkeep read, or null where none did. */
  upkeep?(project: Project, since: string | null): UpkeepLines;
}
