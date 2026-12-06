import assert from "node:assert/strict";
import { test } from "node:test";
import { recordMachineFolder } from "../lib/project.ts";
import { isolateGit, joinedProject, temporaryFolder } from "../lib/testing.ts";
import { doctor } from "./doctor.ts";

isolateGit();

function shown(folder: string): string {
  const lines: string[] = [];
  doctor(folder, (line) => lines.push(line));
  return lines.join("\n");
}

test("outside a project it says the tools of this machine, each present or missing with how to install it", () => {
  const text = shown(temporaryFolder());
  assert.match(text, /^On this machine:\nok {7}Node\.js \d+\.\d+\.\d+\nok {7}git \d+\.\d+/);
  assert.match(
    text,
    /^(ok {7}gitleaks \d|missing {2}gitleaks: without it no scan reads the repository's history for secrets\. Install: )/m,
  );
  assert.match(text, /No honsha\.json at or above .+: no project to look at\.$/);
});

test("in a project it says the profile, the guard that it puts in place, and the machine's folder", () => {
  const project = joinedProject();
  const first = shown(project);
  assert.match(
    first,
    /^In this project, .+:\nok {7}honsha\.json\nok {7}the pre-push guard, which was missing and is now in place$/m,
  );
  assert.match(first, /^missing {2}the machine's folder: it is known once a session with the plugin has started/m);

  recordMachineFolder(project, temporaryFolder());
  const second = shown(project);
  assert.match(second, /^ok {7}the pre-push guard$/m);
  assert.match(second, /^ok {7}the machine's folder/m);
});

test("it says so where the profile names no command that checks the project", () => {
  assert.match(shown(joinedProject({})), /^missing {2}the commands that check the project/m);
});
