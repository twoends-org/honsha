import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { recordMachineFolder } from "../lib/project.ts";
import { commitFile, isolateGit, joinedProject, temporaryFolder } from "../lib/testing.ts";
import { doctor } from "./doctor.ts";

isolateGit();

/** What it says of this folder, on a machine whose home holds this folder of the plugin's: an empty one by default. */
function shown(folder: string, home = temporaryFolder()): string {
  const lines: string[] = [];
  doctor(folder, (line) => lines.push(line), home);
  return lines.join("\n");
}

test("outside a project it says the tools of this machine, each present or missing with how to install it", () => {
  const text = shown(temporaryFolder());
  assert.match(text, /^On this machine:\nok {7}Node\.js \d+\.\d+\.\d+\nok {7}git \d+\.\d+/);
  assert.match(
    text,
    /^(ok {7}gitleaks \d|missing {2}gitleaks: without it no scan reads the repository's history for secrets\. Install: )/m,
  );
  assert.match(
    text,
    /^(ok {7}osv-scanner \d|missing {2}osv-scanner: without it no scan reads the project's dependencies for known vulnerabilities\. Install: )/m,
  );
  assert.match(text, /No honsha\.json at or above .+: no project to look at\.$/);
});

test("in a project it says the profile, the guard that it puts in place, and the machine's folder", () => {
  const project = joinedProject();
  const first = shown(project);
  assert.match(
    first,
    /^In this project, .+:\nok {7}honsha\.json\nok {7}the pre-push guard, which was missing and is now in place\nok {7}the commit check, which was missing and is now in place$/m,
  );
  assert.match(first, /^missing {2}the machine's folder: it is known once a session with the plugin has started/m);

  recordMachineFolder(project, temporaryFolder());
  const second = shown(project);
  assert.match(second, /^ok {7}the pre-push guard\nok {7}the commit check$/m);
  assert.match(second, /^ok {7}the machine's folder/m);
});

test("it says which model and effort the reviewers and assessors run on, in a project and outside one", () => {
  const home = temporaryFolder();
  const unsaid =
    /^ok {7}the reviewers and assessors run on model: the session's, effort: the platform's own: `honsha levels set strong model\|effort <name>` gives them another$/m;
  assert.match(shown(temporaryFolder(), home), unsaid);
  assert.match(shown(joinedProject(), home), unsaid);

  writeFileSync(join(home, "levels.json"), '{"strong": {"model": "model-x"}}\n');
  assert.match(
    shown(temporaryFolder(), home),
    /^ok {7}the reviewers and assessors run on model: `model-x`, effort: the platform's own: /m,
  );
  writeFileSync(join(home, "levels.json"), '{"strong": {"model": "model-x", "effort": "high"}}\n');
  assert.match(shown(temporaryFolder(), home), /run on model: `model-x`, effort: `high`: /);
  writeFileSync(join(home, "levels.json"), '{"light": {"model": "model-y"}}\n');
  assert.match(shown(temporaryFolder(), home), unsaid);
  writeFileSync(join(home, "levels.json"), "strong = model-x\n");
  assert.match(shown(temporaryFolder(), home), /^wrong {4}levels\.json is not JSON: .+\(.+\/levels\.json\)$/m);
});

test("it says where the hub of this machine is, in a project and outside one, and whether its folder is there", () => {
  const home = temporaryFolder();
  const off = /^off {6}the hub: no folder of this machine is named as it\. `honsha hub <folder>` names one$/m;
  assert.match(shown(temporaryFolder(), home), off);
  assert.match(shown(joinedProject(), home), off);

  const hub = join(temporaryFolder(), "hub");
  mkdirSync(hub);
  writeFileSync(join(home, "hub.json"), `${JSON.stringify({ folder: hub })}\n`);
  const ok = /^ok {7}the hub of this machine is .+\/hub, by .+\/hub\.json$/m;
  assert.match(shown(temporaryFolder(), home), ok);
  assert.match(shown(joinedProject(), home), ok);

  rmSync(hub, { recursive: true });
  assert.match(
    shown(temporaryFolder(), home),
    /^missing {2}the hub: .+\/hub\.json names .+\/hub, and no folder is there\. `honsha hub <folder>` names another$/m,
  );
  writeFileSync(join(home, "hub.json"), `folder = ${hub}\n`);
  assert.match(shown(temporaryFolder(), home), /^wrong {4}hub\.json is not JSON: .+\(.+\/hub\.json\)$/m);
});

test("it says whether the lines that a work adds are held to a coverage, and by which key of the profile where they are not", () => {
  assert.match(
    shown(joinedProject()),
    /^off {6}the coverage of the lines that a work adds: `coverageReport` in the profile names no report\. /m,
  );
  const on = shown(joinedProject({ coverageReport: "lcov.info", coverageMinimum: 85 }));
  assert.match(on, /^ok {7}the tests must run 85% of the lines that a work adds, by lcov\.info$/m);
  assert.doesNotMatch(on, /^off {6}the coverage/m);
});

test("it says so where the profile names no command that checks the project", () => {
  assert.match(shown(joinedProject({})), /^missing {2}the commands that check the project/m);
});

test("with the node pack it names the lockfile of a package manager that is not pnpm, in any folder, and says nothing of pnpm's", () => {
  const project = joinedProject({ verify: ["pnpm test"], packs: ["node"] });
  commitFile(project, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  assert.doesNotMatch(shown(project), /pnpm alone/);
  commitFile(project, "package-lock.json", "{}\n");
  commitFile(project, "web/yarn.lock", "\n");
  const text = shown(project);
  assert.match(
    text,
    /^old {6}package-lock\.json: with the `node` pack the package manager is pnpm alone\. Move the project to it in a work of its own, which the quick lane cannot close/m,
  );
  assert.match(text, /^old {6}web\/yarn\.lock: with the `node` pack the package manager is pnpm alone/m);
  assert.doesNotMatch(text, /pnpm-lock\.yaml: with/);
});

test("a project without the node pack is told nothing of pnpm, whatever lockfile it holds", () => {
  const project = joinedProject({ verify: ["mvn verify"] });
  commitFile(project, "tools/package-lock.json", "{}\n");
  assert.doesNotMatch(shown(project), /pnpm/);
});

test("of a project on GitHub it says whether the host protects the default branch and runs the checks", () => {
  const project = joinedProject({ provider: "github", verify: ["pnpm test"] });
  const text = shown(project);
  // The repository has no remote, so a gh that is installed cannot read the branch, and one that is not is said.
  assert.match(text, /^(unknown {2}whether GitHub protects `main`: gh could not read it \(.+\)|missing {2}gh: )/m);
  assert.match(
    text,
    /^(unknown {2}whether GitHub warns of vulnerable dependencies: gh could not read it \(.+\)|missing {2}gh: )/m,
  );
  assert.match(text, /^missing {2}a pipeline on the host that runs the project's checks: the repository holds none/m);

  commitFile(project, ".github/workflows/check.yml", "jobs:\n  check:\n    steps:\n      - run: pnpm test\n");
  assert.match(shown(project), /^ok {7}a pipeline of the repository runs `pnpm test`$/m);
  // A project that is on no host is told nothing of one. Its own folder is named too, and the path of a temporary
  // folder may hold any letters: it is left out of what is read.
  const hostless = joinedProject({ verify: ["pnpm test"] });
  const told = shown(hostless).replace(hostless.replaceAll("\\", "/"), "<the project>");
  assert.match(told, /^In this project, <the project>:$/m);
  assert.doesNotMatch(told, /GitHub|gh|pipeline|host/);
});

test("of a project on another host it says what it cannot ask, and reads the pipelines that the repository holds", () => {
  const project = joinedProject({ provider: "other", verify: ["mvn verify"] });
  const text = shown(project);
  assert.match(text, /^unknown {2}whether the repository's host protects `main`: the plugin can ask GitHub alone/m);
  assert.match(
    text,
    /^unknown {2}whether the repository's host warns of vulnerable dependencies: the plugin can ask GitHub alone/m,
  );
  assert.match(text, /^missing {2}a pipeline on the host that runs the project's checks: the repository holds none/m);
  assert.doesNotMatch(text, /gh: |GitHub protects/);

  commitFile(project, ".gitlab-ci.yml", "check:\n  script:\n    - mvn verify\n");
  assert.match(shown(project), /^ok {7}a pipeline of the repository runs `mvn verify`$/m);
});
