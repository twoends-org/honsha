// `honsha upgrade`: brings the files that the plugin wrote in a project to the form that this version writes them in,
// where a version changed it. The modules that keep the files give the steps. A project of an older form goes on as it is
// until then: each version reads the form before its own too.

import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "../../base/git.ts";
import { parseObject } from "../../base/json.ts";
import { keeperOf } from "../../base/keeper.ts";
import type { Module } from "../../base/module.ts";
import { PROFILE_FILE } from "../../base/paths.ts";
import { FORMAT, type Profile } from "../../base/profile.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { allModules } from "../../base/registry.ts";
import { init } from "./init.ts";

/** The line of the start of a session in a project whose files are of an older form: none elsewhere. */
export const startLine = ({ format }: Pick<Profile, "format">): string[] =>
  format < FORMAT
    ? ["Its files are of an older form: propose `honsha upgrade` to the person, as a change of its own."]
    : [];

/** What the doctor says of it. */
export const doctorLine = ({ format }: Pick<Profile, "format">): string[] =>
  format < FORMAT
    ? [
        `old      the form of the project's files is ${format}, and this version of the plugin writes the form ` +
          `${FORMAT}: \`honsha upgrade\` brings them to it, as a change of the project`,
      ]
    : [];

/** The keys of a text of JSON in one order, or null where it is none. */
function sorted(text: string): string | null {
  try {
    return JSON.stringify(
      Object.entries(JSON.parse(text) as object).toSorted(([one], [other]) => (one < other ? -1 : 1)),
    );
  } catch {
    return null;
  }
}

/** Writes the form down in the profile, and leaves the rest of its text as the project wrote it where that can be. */
function writeForm(root: string, format: number): void {
  const file = join(root, PROFILE_FILE);
  const text = readFileSync(file, "utf8");
  const wanted = JSON.stringify(
    { ...parseObject(text, PROFILE_FILE, "with the keys of the profile"), format },
    null,
    2,
  );
  const there = /("format"\s*:\s*)\d+/;
  const edited = there.test(text)
    ? text.replace(there, (_, key: string) => `${key}${format}`)
    : text.replace("{", () => `{\n  "format": ${format},`);
  writeFileSync(file, sorted(edited) === sorted(wanted) ? edited : `${wanted}\n`);
}

/**
 * Takes one form after the other, each by the steps of the modules, whether they are on or off, and writes it down after
 * each, so that a run that was cut short goes on from there, once what it
 * changed is committed or put back. Then it puts in place what `init` would, and is missing.
 */
export function upgrade(folder: string, log: Log, modules: Module[] = allModules(), form = FORMAT): void {
  const { root, profile } = projectAt(folder);
  if (profile.format >= form) {
    log(`ok       the form of the project's files is ${profile.format}, the one that this version writes`);
    init(root, log);
    return;
  }
  if (git(root, "status", "--porcelain") !== "") {
    throw new Error(
      "there are changes that are not committed, and nothing was changed: commit them first, so that what the upgrade " +
        "changes is read by itself; where they are what an upgrade that stopped half-way left, commit them too, and it " +
        "goes on from there",
    );
  }
  for (let to = profile.format + 1; to <= form; to += 1) {
    for (const { steps = [] } of modules)
      for (const step of steps) if (step.to === to) for (const each of step.run(root)) log(`changed  ${each}`);
    writeForm(root, to);
    log(`ok       the form of the project's files is ${to}`);
  }
  init(root, log);
  log("");
  log(`Read what changed with \`git diff\`: it is a change like any other. ${keeperOf(projectAt(root)).begins}.`);
}
