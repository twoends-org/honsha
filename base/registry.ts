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

/** Every module that the plugin holds, by name. */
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

/** What a profile says of the modules. Without a `provider` no module of a host is on: for a guard `guardedHost` says it. */
type Off = { modulesOff: string[]; provider?: string };

/** The modules that are on in a project, by its profile: of those of a host, the one that `provider` names. */
export const modulesOn = ({ modulesOff, provider }: Off): Module[] =>
  allModules().filter(({ always, host, name }) =>
    host === undefined ? always === true || !modulesOff.includes(name) : name === provider,
  );

/** The modules that the person turned off. */
export const modulesOffIn = ({ modulesOff }: Off): Module[] =>
  allModules().filter(({ always, host, name }) => always !== true && host === undefined && modulesOff.includes(name));

/** What a command or an agent of a module that is off is refused with. */
export const offHere = ({ name, title }: Module): string =>
  `the module \`${name}\` (${title}) is off in this project, by \`modulesOff\` in ${PROFILE_FILE}: go on without it. ` +
  "The person alone turns it on";
