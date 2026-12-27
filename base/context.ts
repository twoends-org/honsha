// What a session receives when it starts in a project that has joined. It is kept small on purpose: it names where the
// rest is, and a line enters it only where the thing that it names exists.

import { cardsOf, readCard } from "./cards.ts";
import { kindIn } from "./files.ts";
import type { Project } from "./project.ts";
import { modulesOffIn, modulesOn } from "./registry.ts";

/**
 * With every line that can enter it at its longest, whichever modules are off, and the branch and the language of the
 * profile as long as the profile's checks take them. A test holds it: a new line that would pass it takes the place of
 * another.
 */
export const CONTEXT_MAX_CHARS = 2250;

/** `today` is the day, as `2026-12-06`. */
export function startContext(project: Project, today: string): string {
  const { profile } = project;
  const modules = modulesOn(profile);
  const off = modulesOffIn(profile).map(({ name }) => `\`${name}\``);
  const rules = [
    ...modules.flatMap((module) => module.rules?.(project) ?? []),
    "Ask before you assume, and stop to ask when the change leaves what was agreed.",
    `Write the project's documents (\`docs/\`) in the language \`${profile.language}\`, under their templates' headings.`,
  ];
  return [
    "# Honsha",
    "",
    "In this repository the person decides; you ask, propose and do the work.",
    "",
    ...cardsOf(modules, "start").flatMap((card) => [readCard(card).trim().replace(/^# /, "## "), ""]),
    "## Rules",
    "",
    ...rules.map((rule, index) => `${index + 1}. ${rule}`),
    "",
    "## This project",
    "",
    ...(kindIn(project.root, "docs/project") === "folder"
      ? ["- `docs/project/` says what the project is and how it is built: read what you touch."]
      : []),
    ...modules.flatMap((module) => module.start?.(project, today) ?? []).map((line) => `- ${line}`),
    ...(off.length === 0
      ? []
      : [`- Off here, with their skills and commands (\`honsha modules\`): ${off.join(", ")}.`]),
    "",
  ].join("\n");
}
