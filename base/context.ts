// What a session receives when it starts in a project that has joined. It is kept small on purpose: it names where
// the rest is, and a line enters it only when the thing that it names exists. The modules that are on give its rules
// and its lines.

import { cardsOf, readCard } from "./cards.ts";
import { kindIn } from "./files.ts";
import type { Project } from "./project.ts";
import { modulesOffIn, modulesOn } from "./registry.ts";

/**
 * The most that the start context may weigh with every line that can enter it at its longest, and with the two names
 * that a profile gives it, its branch and its language, as long as the profile's own checks take them. A test holds
 * it.
 */
export const CONTEXT_LIMIT = 2100;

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
