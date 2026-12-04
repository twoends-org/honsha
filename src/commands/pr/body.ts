// The PR body (design §7 step 6). The worker writes the narrative in a file with exactly these sections, in
// any order, deeper headings allowed inside them:
//
//   ## What changed
//   ## Why
//   ## Documentation     the documents the change updated, or why none needed it (core)
//   ## Risks
//   ## Follow-ups
//
// `pr` checks it and adds what the scripts know: the work item, the flags, how it was verified, which
// checklists applied, the review's open points and the findings not applied, each with its reason. The open points
// include the commits no round reviewed and the findings fixed in them, each with those commits. The review's other
// non-blocking findings join the follow-ups.
//
// `## Follow-ups` is a stable format: `sweep` turns it into issues after the merge (design §7 step 8). It is the
// body's last section and holds either the line "None." or one follow-up per line, each on a single line:
//
//   - [ ] <what to do>
//
// `sweep` makes an issue of every unticked item; the person drops one by ticking it (`- [x]`) before the merge.
import { CliError } from "../../lib/errors.ts";
import type { WorkItem } from "../../lib/state.ts";

export interface Narrative {
  whatChanged: string;
  why: string;
  documentation: string;
  risks: string;
  followUps: string[];
}

export interface BodyParts {
  item: WorkItem;
  /** The issue is in the PR's repository, so merging closes it. */
  closes: boolean;
  flags: string[];
  narrative: Narrative;
  verified: string[];
  checklists: string;
  openPoints: string[];
  reviewFollowUps: string[];
  /** Findings the session did not apply, with the reason the fix round upheld. */
  notApplied: string[];
}

const FOLLOW_UPS = "Follow-ups";
const NARRATIVE = ["What changed", "Why", "Documentation", "Risks", FOLLOW_UPS];
const NOT_APPLIED = "Findings not applied";
const GENERATED = ["Flags", "How it was verified", "Checklists applied", "Open points for the person", NOT_APPLIED];
const FOLLOW_UP = /^- \[ \] +(\S.*)$/;
const NONE = /^none\.?$/i;

/** Checks the worker's file; throws one error listing every problem. */
export function readNarrative(text: string): Narrative {
  const { before, sections } = splitSections(text);
  const problems = before.trim() === "" ? [] : [`text before the first heading: start with "## What changed"`];
  const found = new Map<string, string>();
  for (const [name, content] of sections) {
    if (GENERATED.includes(name)) problems.push(`"## ${name}" is written by honsha pr: remove it`);
    else if (!NARRATIVE.includes(name)) problems.push(`unknown section "## ${name}"`);
    else if (found.has(name)) problems.push(`"## ${name}" appears twice`);
    else found.set(name, content);
  }
  for (const name of NARRATIVE) {
    if (!found.has(name)) problems.push(`missing "## ${name}"`);
    else if (found.get(name) === "") problems.push(`"## ${name}" is empty`);
  }
  const list = found.get(FOLLOW_UPS) ?? "";
  const followUps: string[] = [];
  for (const line of NONE.test(list)
    ? []
    : list
        .split("\n")
        .map((raw) => raw.trim())
        .filter((raw) => raw !== "")) {
    const [, followUp] = FOLLOW_UP.exec(line) ?? [];
    if (followUp === undefined)
      problems.push(`"## ${FOLLOW_UPS}" takes "None." or one "- [ ] <text>" line per follow-up, not: ${line}`);
    else followUps.push(followUp.trim());
  }
  if (problems.length > 0) {
    throw new CliError(
      `the PR body file needs fixing:\n  - ${problems.join("\n  - ")}\nIts sections ` +
        `are ${NARRATIVE.map((name) => `"## ${name}"`).join(", ")}.`,
    );
  }
  const content = (name: string): string => found.get(name) ?? "";
  return {
    whatChanged: content("What changed"),
    why: content("Why"),
    documentation: content("Documentation"),
    risks: content("Risks"),
    followUps,
  };
}

export function composeBody(parts: BodyParts): string {
  const followUps = [...new Set([...parts.narrative.followUps, ...parts.reviewFollowUps].map(oneLine))];
  const head = [
    `Work item: [${parts.item.repo}#${parts.item.number}](${parts.item.url})`,
    ...(parts.closes ? [`Closes #${parts.item.number}`] : []),
  ];
  const sections = [
    head.join("\n"),
    ...(parts.flags.length > 0 ? [section("Flags", bullets(parts.flags))] : []),
    section("What changed", parts.narrative.whatChanged),
    section("Why", parts.narrative.why),
    section("Documentation", parts.narrative.documentation),
    section("How it was verified", bullets(parts.verified)),
    section("Checklists applied", parts.checklists),
    section("Risks", parts.narrative.risks),
    section(
      "Open points for the person",
      parts.openPoints.length > 0 ? bullets(parts.openPoints.map(oneLine)) : "None.",
    ),
    ...(parts.notApplied.length > 0 ? [section(NOT_APPLIED, bullets(parts.notApplied.map(oneLine)))] : []),
    section(FOLLOW_UPS, followUps.length > 0 ? followUps.map((text) => `- [ ] ${text}`).join("\n") : "None."),
  ];
  return `${sections.join("\n\n")}\n`;
}

/** Level-two sections, outside code fences, with their trimmed content. */
function splitSections(text: string): { before: string; sections: [string, string][] } {
  const before: string[] = [];
  const sections: [string, string[]][] = [];
  let fenced = false;
  for (const line of text.replace(/\r\n/g, "\n").split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^## +(.+?)[ #]*$/.exec(line);
    if (heading) sections.push([heading[1] ?? "", []]);
    else (sections.at(-1)?.[1] ?? before).push(line);
  }
  return { before: before.join("\n"), sections: sections.map(([name, lines]) => [name, lines.join("\n").trim()]) };
}

function section(name: string, content: string): string {
  return `## ${name}\n\n${content}`;
}

function bullets(items: string[]): string {
  return items.map((item) => `- ${item}`).join("\n");
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}
