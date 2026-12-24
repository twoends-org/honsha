// `honsha modules`: the parts that the plugin is made of, and which of them are off in this project.

import { findProjectRoot, PROFILE_FILE } from "../../base/paths.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { readProfile } from "../../base/profile.ts";
import { allModules, modulesOffIn } from "../../base/registry.ts";

export function modules(folder: string, log: Log): void {
  const root = findProjectRoot(folder);
  const off = root === null ? [] : modulesOffIn(projectAt(folder).profile);
  const named = root === null ? [] : modulesOffIn(readProfile(root));
  for (const module of allModules().filter(({ host }) => host === undefined)) {
    log(`${(off.includes(module) ? "off" : "on").padEnd(9)}${module.name}: ${module.title}`);
    if (named.includes(module) && !off.includes(module))
      log(`         turned off in ${PROFILE_FILE} here, and on until the default branch holds that`);
    log(`         without it ${module.without}`);
  }
  const provider = root === null ? null : projectAt(folder).profile.provider;
  for (const { name, title, without, host } of allModules()) {
    if (host === undefined) continue;
    log(`${(name === provider ? "on" : "off").padEnd(9)}${name}: ${title}, by \`provider\` in ${PROFILE_FILE}`);
    log(`         without it ${without}`);
  }
  log("");
  log(
    `\`modulesOff\` in ${PROFILE_FILE} names those that a project goes without, on the person's word: their commands and agents are refused there, their git hooks are taken away, and their skills do not apply. In a project that has joined, one goes off once the default branch holds it there.`,
  );
}
