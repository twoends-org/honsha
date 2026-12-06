// What a session receives when it starts in a project that has joined. It is kept small on purpose: it names where
// the rest is, and a line enters it only when the thing that it names exists.

import { assessmentLine, type Kind } from "./assessment.ts";
import { cardNames } from "./cards.ts";
import { lessonsLine } from "./lessons.ts";
import type { GuardState } from "./pre-push.ts";
import type { Profile } from "./profile.ts";

/** The most that the start context may weigh for a profile as `honsha init` writes it. A test holds it. */
export const CONTEXT_LIMIT = 2000;

export interface StartInput {
  profile: Profile;
  /** The text of `core/first-principles.md`. */
  principles: string;
  guard: GuardState;
  /** The topics that hold a lesson, the project's and the machine's. */
  lessons: { project: string[]; machine: string[] };
  /** The text of the project's last report of each kind, or null where it has none, and the day as `2026-12-06`. */
  assessment: { reports: Record<Kind, string | null>; today: string };
}

function guardNote(guard: GuardState): string[] {
  if (guard === "foreign" || guard === "hooks-path") {
    return [
      "- The pre-push guard is not in place here, since the repository has hooks of its own: only rule 3 stops a wrong push.",
    ];
  }
  if (guard === "not-a-repository") return ["- This folder is not a git repository: tell the person."];
  return [];
}

function verifyLine(commands: string[]): string {
  if (commands.length === 0) {
    return "- No command that checks the project is set (`verify` in `honsha.json`): ask the person which ones do, and add them.";
  }
  return `- \`honsha verify\` checks the project: ${commands.map((command) => `\`${command}\``).join(", then ")}.`;
}

export function startContext({ profile, principles, guard, lessons, assessment }: StartInput): string {
  return [
    "# Honsha",
    "",
    "This repository follows the Honsha workflow: the person decides and merges; you ask, propose and do the work.",
    "",
    principles.trim().replace(/^# /, "## "),
    "",
    "## Rules",
    "",
    "1. Change nothing here outside a piece of work: before the first change, follow the skill `honsha:work`.",
    "2. Ask before you assume, and stop to ask when the work leaves what was agreed.",
    `3. Never merge, never push to \`${profile.defaultBranch}\`, never force-push, never skip a hook (\`--no-verify\`).`,
    `4. Write the project's documents (\`docs/\`) in the language \`${profile.language}\`, under the headings that their templates give.`,
    "",
    "## This project",
    "",
    verifyLine(profile.verify),
    "- `docs/project/` says what the project is and how it is built: read the file that your work touches.",
    `- \`honsha topics\` says when to consider what, and prints the cards of the practice: ${cardNames(profile.packs).join(", ")}.`,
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
