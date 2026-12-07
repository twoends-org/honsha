// What a session receives when it starts in a project that has joined. It is kept small on purpose: it names where
// the rest is, and a line enters it only when the thing that it names exists.

import { assessmentLine, type Kind } from "./assessment.ts";
import { cardNames } from "./cards.ts";
import { lessonsLine } from "./lessons.ts";
import type { HookState } from "./git-hooks.ts";
import type { Profile } from "./profile.ts";

/**
 * The most that the start context may weigh with every line that can enter it at its longest, for a project of two
 * packs under the branch and the language of a new profile: the names that a profile holds have no bound of their
 * own. A test holds it.
 */
export const CONTEXT_LIMIT = 2000;

export interface StartInput {
  profile: Profile;
  /** The packs of the project that this machine has: one that it lacks is `honsha topics`'s and `honsha doctor`'s to say. */
  packs: string[];
  /** The text of `core/first-principles.md`. */
  principles: string;
  guard: HookState;
  /** The topics that hold a lesson, the project's and the machine's. */
  lessons: { project: string[]; machine: string[] };
  /** The text of the project's last report of each kind, or null where it has none, and the day as `2026-12-06`. */
  assessment: { reports: Record<Kind, string | null>; today: string };
}

/** A guard that is not in place is `honsha doctor`'s to say: rule 3 holds with it and without it. */
function guardNote(guard: HookState): string[] {
  return guard === "not-a-repository" ? ["- This folder is not a git repository: tell the person."] : [];
}

function verifyLine(commands: string[]): string {
  if (commands.length === 0) {
    return "- `verify` in `honsha.json` is empty: ask the person which commands check the project, and add them.";
  }
  // The commands are the profile's to name: a line that listed them would grow with them.
  return "- `honsha verify` runs the project's checks.";
}

export function startContext({ profile, packs, principles, guard, lessons, assessment }: StartInput): string {
  return [
    "# Honsha",
    "",
    "In this repository the person decides and merges; you ask, propose and do the work.",
    "",
    principles.trim().replace(/^# /, "## "),
    "",
    "## Rules",
    "",
    "1. Change nothing outside a piece of work: before the first change, follow the skill `honsha:work`.",
    "2. Ask before you assume, and stop to ask when the work leaves what was agreed.",
    `3. Never merge, never push to \`${profile.defaultBranch}\`, never force-push, never skip a hook (\`--no-verify\`).`,
    `4. Write the project's documents (\`docs/\`) in the language \`${profile.language}\`, under their templates' headings.`,
    "",
    "## This project",
    "",
    verifyLine(profile.verify),
    "- `docs/project/` says what the project is and how it is built: read what your work touches.",
    `- \`honsha topics\` says when to consider what, and prints a card: ${cardNames(packs).join(", ")}.`,
    ...lessonsLine(lessons.project, lessons.machine),
    ...assessmentLine(
      [
        { kind: "security", report: assessment.reports.security, days: profile.securityAssessmentDays },
        { kind: "quality", report: assessment.reports.quality, days: profile.qualityAssessmentDays },
      ],
      assessment.today,
    ),
    ...guardNote(guard),
    "",
  ].join("\n");
}
