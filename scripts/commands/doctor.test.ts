import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { commitFile, isolateGit, joinedProject, placeHub, temporaryFolder, TEST_PACKS } from "../lib/testing.ts";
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

test("in a project it says the profile and the guard that it puts in place", () => {
  const project = joinedProject();
  const first = shown(project);
  assert.match(
    first,
    /^In this project, .+:\nok {7}honsha\.json\nok {7}the pre-push guard, which was missing and is now in place\nok {7}the commit check, which was missing and is now in place$/m,
  );
  assert.match(shown(project), /^ok {7}the pre-push guard\nok {7}the commit check$/m);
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

/** A home of the plugin's whose hub holds these packs, the tests' own where none is given. */
function homeWithHub(packs?: Record<string, object | null>): string {
  const home = temporaryFolder();
  placeHub(packs, home);
  return home;
}

test("it names the packs that the hub holds, and says so of a hub that holds none", () => {
  assert.match(shown(temporaryFolder(), homeWithHub()), /^ok {7}the packs of the hub: alpha, beta$/m);
  assert.match(
    shown(temporaryFolder(), homeWithHub({})),
    /^off {6}the packs of the hub: it holds none\. A pack is a card, `packs\/<name>\.md` in the hub, /m,
  );
  // A machine that names no hub is told so in the hub's own line, and nothing of packs.
  assert.doesNotMatch(shown(temporaryFolder()), /the packs of the hub/);
});

test("of a hub without its folder of packs it says that it holds none, and of a hub that is gone the hub's line alone", () => {
  const home = temporaryFolder();
  const hub = placeHub(TEST_PACKS, home);
  rmSync(join(hub, "packs"), { recursive: true });
  assert.match(shown(temporaryFolder(), home), /^off {6}the packs of the hub: it holds none\. /m);
  rmSync(hub, { recursive: true });
  const gone = shown(temporaryFolder(), home);
  assert.match(gone, /^missing {2}the hub: /m);
  assert.doesNotMatch(gone, /the packs of the hub/);
});

test("it says what is wrong with a pack of the hub, its card or the file of what it knows, with the file's path", () => {
  const home = temporaryFolder();
  const hub = placeHub({ alpha: { detects: [] }, beta: null }, home);
  writeFileSync(join(hub, "packs", "beta.md"), "Beta\n\nWhen: always.\n");
  const text = shown(temporaryFolder(), home);
  assert.match(text, /^ok {7}the packs of the hub: alpha, beta$/m);
  assert.match(
    text,
    /^wrong {4}packs\/alpha\.json holds "detects", and it holds `detect` and `old` alone: until it is corrected the pack knows nothing of a repository \(.+\/packs\/alpha\.json\)$/m,
  );
  assert.match(
    text,
    /^wrong {4}the card of the pack `beta`: it must open with its title, `# <title>`, .+ \(.+\/packs\/beta\.md\)$/m,
  );
  assert.equal(text.match(/^wrong /gm)?.length, 2);
});

test("it names the topics of the hub's lessons, and says what is wrong with a file that a hand wrote", () => {
  const home = temporaryFolder();
  const hub = placeHub(TEST_PACKS, home);
  assert.match(
    shown(temporaryFolder(), home),
    /^off {6}the lessons of the hub: it holds none\. They are written in the hub's own repository, never from another project: a topic is a file, `lessons\/<topic>\.md`, /m,
  );

  mkdirSync(join(hub, "lessons"));
  writeFileSync(
    join(hub, "lessons", "store.md"),
    "# Lessons: store\n\n## 2026-12-01\n\n- Symptom: one\n- Cause: b\n- Do: c\n\n## 2026-12-02\n\n- Symptom: two\n- Cause: b\n- Do: c\n",
  );
  writeFileSync(join(hub, "lessons", "shell.md"), "# Lessons: shell\n\n## 2026-12-02\n\n- Symptom: a\n- Do: c\n");
  // A file whose name is no topic's is the hub's own, and nothing is said of it.
  writeFileSync(join(hub, "lessons", "README.md"), "# The lessons\n");
  const text = shown(temporaryFolder(), home);
  assert.match(text, /^ok {7}the lessons of the hub: shell \(1\), store \(2\)$/m);
  assert.match(
    text,
    /^wrong {4}the hub's lessons of `shell`: lesson 1, "2026-12-02", lacks `Cause` \(.+\/lessons\/shell\.md\)$/m,
  );
  assert.equal(text.match(/^wrong /gm)?.length, 1);

  // A machine that names no hub, or whose hub is gone, is told so in the hub's own line, and nothing of lessons.
  assert.doesNotMatch(shown(temporaryFolder()), /the lessons of the hub/);
  rmSync(hub, { recursive: true });
  assert.doesNotMatch(shown(temporaryFolder(), home), /the lessons of the hub/);
});

test("with a file of the hub's that cannot be read it says so, and every pack of the profile is one that the machine lacks", () => {
  const home = homeWithHub();
  writeFileSync(join(home, "hub.json"), "folder = here\n");
  const text = shown(joinedProject({ verify: ["mvn verify"], packs: ["alpha"] }), home);
  assert.match(text, /^wrong {4}hub\.json is not JSON: /m);
  assert.doesNotMatch(text, /the packs of the hub/);
  assert.match(text, absent("alpha"));
});

/** The line that says of a pack that the profile names it and this machine lacks it. */
function absent(pack: string): RegExp {
  return new RegExp(`^missing {2}the pack \`${pack}\`, which the profile names: not found on this machine\\. `, "m");
}

test("a pack that the profile names and the machine lacks is said, and stops nothing", () => {
  const project = joinedProject({ verify: ["mvn verify"], packs: ["alpha", "gamma"] });
  const here = shown(project, homeWithHub());
  assert.match(here, absent("gamma"));
  assert.doesNotMatch(here, absent("alpha"));
  // The rest of the project is said all the same.
  assert.match(here, /^off {6}the coverage of the lines that a work adds/m);

  // Without a hub every pack of the profile is one that the machine lacks.
  const nowhere = shown(project);
  assert.match(nowhere, absent("alpha"));
  assert.match(nowhere, absent("gamma"));
});

test("with a pack it names the tracked files that the pack calls old, in any folder, and no other", () => {
  const home = homeWithHub();
  const project = joinedProject({ verify: ["mvn verify"], packs: ["alpha"] });
  commitFile(project, "alpha.sum", "\n");
  assert.doesNotMatch(shown(project, home), /^old /m);
  commitFile(project, "alpha.lock", "\n");
  commitFile(project, "web/alpha.lock", "\n");
  const text = shown(project, home);
  assert.match(text, /^old {6}alpha\.lock: with the `alpha` pack the lockfile is `alpha\.sum` alone$/m);
  assert.match(text, /^old {6}web\/alpha\.lock: with the `alpha` pack the lockfile is `alpha\.sum` alone$/m);
  assert.doesNotMatch(text, /alpha\.sum: with/);
});

test("a project without the pack, or on a machine that lacks it, is told nothing of what the pack calls old", () => {
  const project = joinedProject({ verify: ["mvn verify"] });
  commitFile(project, "tools/alpha.lock", "\n");
  assert.doesNotMatch(shown(project, homeWithHub()), /^old /m);
  const named = joinedProject({ verify: ["mvn verify"], packs: ["alpha"] });
  commitFile(named, "alpha.lock", "\n");
  assert.doesNotMatch(shown(named), /^old /m);

  // A pack is its card: what is left of one whose card is gone speaks for no pack.
  const home = temporaryFolder();
  rmSync(join(placeHub(TEST_PACKS, home), "packs", "alpha.md"));
  const cardless = shown(named, home);
  assert.match(cardless, absent("alpha"));
  assert.doesNotMatch(cardless, /^old /m);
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
