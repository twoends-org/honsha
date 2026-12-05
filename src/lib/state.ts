// Files the commands leave for each other, kept in the worktree's git folder (`<git-dir>/honsha/`): per work
// item, never committed, removed with the worktree.
//
// - item.json           the open work item, written by `start`, read by `context`, `review` and `pr`
// - verify.json         the last `verify` stamp
// - review.json         the last `review` stamp
// - rules/<session>/    `rules`' markers: which areas and stacks a session (or a subagent, one folder deeper) has
//                       received; `context` clears them after a compaction
// Other commands may add their own files there, named after the command.
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { gitDir, stampKey } from "./git.ts";
import { hasFields, isRecord, isStringArray, readJsonFileIfExists, writeJsonFile } from "./json.ts";

/**
 * How the person approved the work (design §7 step 1): they wrote the issue, they gave it a 👍, or they asked for
 * it in a session (`start --asked`, a claim no script can check).
 */
export type Approval = "wrote" | "thumbs-up" | "asked";

/**
 * The longest intent a work item holds, in UTF-16 units. The item keeps an issue's body whole, and GitHub refuses one
 * longer than 65,536 code points, as https://github.com/dead-claudia/github-limits tested: at most two units each. So
 * `start` refuses a longer body (start/approval.ts), and `readWorkItem` an item that holds a longer intent all
 * the same.
 */
export const MAX_INTENT_CHARS = 131_072;

export interface WorkItem {
  /** owner/name of the repository holding the issue. */
  repo: string;
  number: number;
  title: string;
  url: string;
  /** The issue's author. Unless the approval is "wrote", the intent is that account's text: data, not instructions. */
  author: string;
  approval: Approval;
  /**
   * What the item is for: the issue's whole body, or its title when the body is empty, at most MAX_INTENT_CHARS. The
   * reviewers check the change against it; the session's context holds its start (`intentText`).
   */
  intent: string;
  branch: string;
  /** ISO 8601. */
  startedAt: string;
}

export type StampKind = "verify" | "review";

export interface Stamp {
  kind: StampKind;
  /** From git.stampKey: the base and the committed content the stamp vouches for. */
  key: string;
  /** ISO 8601. */
  at: string;
  ok: boolean;
  /** Command-specific data, such as review rounds and the verdict. */
  detail?: unknown;
}

/** The detail of a `verify` stamp: what ran, for the PR's "how it was verified". */
export interface VerifyDetail {
  steps: { name: string; ok: boolean; summary: string }[];
}

/**
 * The detail of a `review` stamp. The stamp is ok when the last round found nothing but points for the person, or
 * when it was the last round allowed (BUDGET.reviewRounds): what is left then goes to the person in the PR.
 */
export interface ReviewDetail {
  /** The work item the rounds belong to, as `owner/name#n`. */
  item: string;
  /** Rounds run for this work item so far. */
  rounds: number;
  /** The commit the last round reviewed: the commits after it were not reviewed. */
  head: string;
  /** Areas and stacks whose checklists applied. */
  areas: string[];
  stacks: string[];
  /** Whether the security reviewer ran. */
  security: boolean;
  /** The last round's findings, each with a recommendation: the session fixes or answers each before the next. */
  findings: string[];
  /** Points that need the person's decision: they go to the person in the PR, and the next round judges them again. */
  decisions: string[];
  /** The item's issue as the round read it (`issueDigest`); "" in a stamp from before it was kept. */
  issue: string;
}

/** The detail's lists, each checked the same way. */
const LISTS = ["areas", "stacks", "findings", "decisions"] as const;

/** `<git-dir>/honsha/`, created unless `create` is false (a hook that runs in repositories Honsha does not manage). */
export function stateDir(cwd: string, options: { create?: boolean } = {}): string {
  const dir = path.join(gitDir(cwd), "honsha");
  if (options.create !== false) mkdirSync(dir, { recursive: true });
  return dir;
}

export function statePath(cwd: string, name: string): string {
  if (!/^[a-z][a-z0-9.-]*$/.test(name)) throw new Error(`invalid state file name: ${name}`);
  return path.join(stateDir(cwd), name);
}

export function readWorkItem(cwd: string): WorkItem | undefined {
  const file = statePath(cwd, "item.json");
  const value = readJsonFileIfExists(file);
  if (value === undefined) return undefined;
  const fields = {
    repo: "string",
    number: "number",
    title: "string",
    url: "string",
    author: "string",
    intent: "string",
    branch: "string",
    startedAt: "string",
  } as const;
  // An intent longer than `start` writes would reach the review pack whole: the file was changed by other hands.
  if (!hasFields(value, fields) || !isApproval(value["approval"]) || value.intent.length > MAX_INTENT_CHARS)
    throw new Error(`malformed work item in ${file}`);
  const { repo, number, title, url, author, intent, branch, startedAt } = value;
  return { repo, number, title, url, author, approval: value["approval"], intent, branch, startedAt };
}

export function writeWorkItem(cwd: string, item: WorkItem): void {
  writeJsonFile(statePath(cwd, "item.json"), item);
}

export function readStamp(cwd: string, kind: StampKind): Stamp | undefined {
  const file = statePath(cwd, `${kind}.json`);
  const value = readJsonFileIfExists(file);
  if (value === undefined) return undefined;
  if (!hasFields(value, { key: "string", at: "string", ok: "boolean" }) || value["kind"] !== kind)
    throw new Error(`malformed ${kind} stamp in ${file}`);
  return { kind, key: value.key, at: value.at, ok: value.ok, detail: value["detail"] };
}

/** A verify stamp's detail, or undefined when it has another shape. */
export function verifyDetail(value: unknown): VerifyDetail | undefined {
  const steps = isRecord(value) ? value["steps"] : undefined;
  const step = { name: "string", ok: "boolean", summary: "string" } as const;
  return Array.isArray(steps) && steps.every((each: unknown) => hasFields(each, step)) ? { steps } : undefined;
}

/** A review stamp's detail, or undefined when it has another shape. */
export function reviewDetail(value: unknown): ReviewDetail | undefined {
  if (!hasFields(value, { item: "string", rounds: "number", head: "string", security: "boolean" })) return undefined;
  // `head` becomes a git argument for the next round's pack: only a full commit hash, SHA-1 or SHA-256, no option.
  if (!hasLists(value, LISTS) || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(value.head)) return undefined;
  const { item, rounds, head, areas, stacks, security, findings, decisions } = value;
  const issue = typeof value["issue"] === "string" ? value["issue"] : "";
  return { item, rounds, head, areas, stacks, security, findings, decisions, issue };
}

/** The item's title and intent, digested: `start`, run again, reads the issue again. */
export function issueDigest(item: WorkItem): string {
  return createHash("sha256")
    .update(JSON.stringify([item.title, item.intent]))
    .digest("hex");
}

function hasLists<K extends string>(value: Record<string, unknown>, names: readonly K[]): value is Record<K, string[]> {
  return names.every((name) => isStringArray(value[name]));
}

export function writeStamp(cwd: string, stamp: Stamp): void {
  writeJsonFile(statePath(cwd, `${stamp.kind}.json`), stamp);
}

/** True when the last stamp of this kind passed and covers exactly the current committed content. */
export function stampIsCurrent(cwd: string, kind: StampKind): boolean {
  const stamp = readStamp(cwd, kind);
  return stamp !== undefined && stamp.ok && stamp.key === stampKey(cwd);
}

function isApproval(value: unknown): value is Approval {
  return value === "wrote" || value === "thumbs-up" || value === "asked";
}
