// Which modules the plugin holds, and which of them are on in a project. A module is found by its folder, so that
// taking the folder away takes the module away: nothing in the base names one.

import { existsSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { Module } from "./module.ts";
import { PLUGIN_ROOT, PROFILE_FILE } from "./paths.ts";

// Loaded with `require`, which gives a module at once: a command and a hook are one short run, with nothing to wait for.
const load = createRequire(import.meta.url);

let kept: Module[] | null = null;

export function allModules(): Module[] {
  kept ??= modulesIn(join(PLUGIN_ROOT, "modules"));
  return kept;
}

function modulesIn(folder: string): Module[] {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(folder, entry.name, "module.ts")))
    .map(({ name }) => {
      const module = (load(join(folder, name, "module.ts")) as { default: Module }).default;
      if (module.name !== name) throw new Error(`the module in modules/${name} calls itself "${module.name}"`);
      return module;
    })
    .toSorted((one, other) => one.name.localeCompare(other.name));
}

/** Without a `provider` no module of a host is on: a guard asks `guardedHost`. */
type Off = { modulesOff: string[]; provider?: string };

export const modulesOn = ({ modulesOff, provider }: Off): Module[] =>
  allModules().filter(({ always, host, name }) =>
    host === undefined ? always === true || !modulesOff.includes(name) : name === provider,
  );

export const modulesOffIn = ({ modulesOff }: Off): Module[] =>
  allModules().filter(({ always, host, name }) => always !== true && host === undefined && modulesOff.includes(name));

export const offHere = ({ name, title }: Module): string =>
  `the module \`${name}\` (${title}) is off in this project, by \`modulesOff\` in ${PROFILE_FILE}: go on without it. ` +
  "The person alone turns it on";
