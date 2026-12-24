// The skills that a module holds, which the platform finds by their folder and no module declares.

import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Module } from "../../base/module.ts";
import { PLUGIN_ROOT } from "../../base/paths.ts";

export function skillsOf({ name }: Pick<Module, "name">): { name: string; file: string }[] {
  const folder = join(PLUGIN_ROOT, "modules", name, "skills");
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => ({ name: entry.name, file: join(folder, entry.name, "SKILL.md") }));
}
