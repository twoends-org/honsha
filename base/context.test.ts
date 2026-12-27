import assert from "node:assert/strict";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CONTEXT_MAX_CHARS, startContext } from "./context.ts";
import { hosts } from "./host.ts";
import { type Profile, BRANCH_LIMIT, defaultProfile, LANGUAGE_LIMIT, parseProfile } from "./profile.ts";
import { projectAt, sharedStateFolder } from "./project.ts";
import { allModules } from "./registry.ts";
import { commitFile, isolateGit, joinedProject } from "./testing.ts";

isolateGit();

const TODAY = "2026-12-06";

const contextOf = (profile: object = {}, today = TODAY): string =>
  startContext(projectAt(joinedProject(profile)), today);

test("it holds the principles under the plugin's own title, the rules numbered and the commands to ask", () => {
  const context = contextOf();
  assert.equal(context.match(/^# /gm)?.length, 1);
  assert.match(context, /^## First principles$/m);
  assert.match(context, /^11\. /m);
  assert.match(context, /follow the skill `honsha:work`/);
  assert.match(context, /^- `honsha topics` says when to consider what, and prints a card: code, security\.$/m);
  assert.doesNotMatch(context, /undefined|null/);
});

test("it names the project's branch and language, and the command that runs its checks without listing them", () => {
  const profile = { defaultBranch: "trunk", language: "it", verify: ["pnpm run lint", "pnpm test"] };
  const context = contextOf(profile);
  assert.match(context, /^\d+\. Never merge or push to `trunk`, force-push or skip a hook, even when asked\.$/m);
  assert.match(context, /in the language `it`/);
  assert.match(context, /^- `honsha verify` runs the project's checks\.$/m);
  assert.match(context, /^- Before you write code, read what it is held to: `honsha topics code`\.$/m);
  assert.doesNotMatch(context, /npm/);
  // However many commands the profile names, the context weighs the same.
  const longer = { ...profile, verify: [...profile.verify, "pnpm run build", "pnpm run e2e"] };
  assert.equal(contextOf(longer).length, context.length);
  assert.match(
    contextOf({ verify: [] }),
    /^- `verify` in `honsha\.json` is empty: ask the person for the project's checks, and add them\.$/m,
  );
});

test("it gives the rule of the host's program where the project is on that host, and nowhere else", () => {
  const rule = /^\d+\. Of `gh`, only read and propose, even when asked\.$/m;
  assert.match(contextOf({ provider: "github" }), rule);
  assert.match(contextOf({ provider: "github", modulesOff: ["guards"] }), rule);
  for (const profile of [{}, { provider: "other" }]) assert.doesNotMatch(contextOf(profile), rule);
});

test("it asks for the person's yes to what others wrote where a session publishes, and nowhere else", () => {
  const rule = /^\d+\. Publish what others wrote, .+ only on the person's yes to its whole diff\.$/m;
  assert.match(contextOf({ modulesOff: ["flow", "guards"] }), rule);
  for (const modulesOff of [[], ["flow"], ["guards"], ["flow", "guards", "review"]])
    assert.doesNotMatch(contextOf({ modulesOff }), rule, modulesOff.join());
});

test("it names the documents of the project only where their folder is there", () => {
  const named = /^- `docs\/project\/` says what the project is and how it is built: read what you touch\.$/m;
  const project = joinedProject();
  rmSync(join(project, "docs", "project"), { recursive: true, force: true });
  assert.doesNotMatch(startContext(projectAt(project), TODAY), named);
  commitFile(project, "docs/project/vision.md", "# Vision\n");
  assert.match(startContext(projectAt(project), TODAY), named);
});

/** What the project has to hold for the lines on its documents, its lessons and its assessments. */
function withEveryLine(root: string): void {
  for (const kind of ["security", "quality"]) {
    mkdirSync(join(root, "docs", kind), { recursive: true });
    const report = `# Assessment\n\n- Assessed: 2026-12-01\n- Commit: abcdef1\n`;
    writeFileSync(join(root, "docs", kind, "assessment.md"), report);
  }
  mkdirSync(join(root, "docs", "project"), { recursive: true });
  mkdirSync(join(root, "docs", "lessons"));
  const lesson = "# Lessons: auth\n\n## 2026-12-06\n\n- Symptom: a\n- Cause: b\n- Do: c\n";
  writeFileSync(join(root, "docs", "lessons", "auth.md"), lesson);
}

test("the start context with every line that can enter it at its longest stays under its limit", () => {
  // `parseProfile` reads them below, so that their lengths are ones that a profile takes.
  const names = {
    defaultBranch: "b".repeat(BRANCH_LIMIT),
    language: "en-abcdefgh-abcdefgh-abcdefgh-abcdefgh".slice(0, LANGUAGE_LIMIT),
  };
  // The line that asks for the commands is longer than the one that names `honsha verify`, and the module of a host has a
  // rule of its own.
  const [host] = hosts()
    .map(({ name }) => ({ name, rules: contextOf({ provider: name }).length }))
    .toSorted((one, other) => other.rules - one.rules);
  // With `flow` and `guards` off longer rules take the place of theirs, on a change that a session publishes; and a
  // module with no line of its own, as `dependencies`, only adds its name to those that are off.
  const profiles = [[], ["flow"], ["flow", "guards"], ["flow", "guards", "dependencies"]].map((modulesOff) =>
    parseProfile(JSON.stringify({ ...names, verify: [], provider: host?.name, modulesOff })),
  );
  // Both reports are ten years old: "never made" is shorter, and an age gains a digit only after twenty-seven years.
  const today = "2036-12-01";
  const repository = joinedProject();
  mkdirSync(sharedStateFolder(repository), { recursive: true });
  // "record unreadable" is longer than any age that has four digits.
  writeFileSync(join(sharedStateFolder(repository), "upkeep-review.json"), "{");
  withEveryLine(repository);
  for (const profile of profiles) {
    const context = startContext({ root: repository, profile }, today);
    assert.match(context, /^- `docs\/project\/` says what the project is /m);
    assert.match(context, /^- Earlier work left lessons: /m);
    assert.match(context, /^- Upkeep due \(record unreadable\)\. /m);
    assert.match(context, /^- `verify` in `honsha\.json` is empty: /m);
    assert.match(context, /^- Assessment due: security \(3653 days old\), quality \(3653 days old\)\. /m);
    assert.ok(context.length <= CONTEXT_MAX_CHARS, `${context.length} characters, over ${CONTEXT_MAX_CHARS}`);
  }
});

test("where modules are off it stays under its limit, names them, and holds nothing that they give", () => {
  const all = allModules().filter(({ always, host }) => always !== true && host === undefined);
  const off = contextOf({ modulesOff: all.map(({ name }) => name) });
  assert.match(
    off,
    new RegExp(`Off here, with their skills and commands \\(\`honsha modules\`\\): .*\`${all[0]?.name}\``),
  );
  assert.doesNotMatch(off, /honsha (?:verify|topics|lesson|review|work)|honsha:|undefined/);
  assert.match(off, /^1\. /m);
  for (const { name } of all) {
    const context = contextOf({ modulesOff: [name] });
    assert.ok(context.length <= CONTEXT_MAX_CHARS, `${context.length} characters, over ${CONTEXT_MAX_CHARS}`);
    assert.match(context, new RegExp(`Off here, .*: \`${name}\`\\.$`, "m"));
  }
});

test("it says that the review of the upkeep is due by the profile's days, and nothing of it while it is current", () => {
  const repository = joinedProject();
  const lines = (days: number): string[] =>
    startContext({ root: repository, profile: { ...defaultProfile(), upkeepReviewDays: days } as Profile }, TODAY)
      .split("\n")
      .filter((line) => /upkeep/i.test(line));
  assert.deepEqual(lines(30), ["- Upkeep due (never made). Tell the person: `/honsha:upkeep` starts it."]);
  mkdirSync(sharedStateFolder(repository), { recursive: true });
  const record = JSON.stringify({ date: "2026-12-01", commit: "a".repeat(40) });
  writeFileSync(join(sharedStateFolder(repository), "upkeep-review.json"), record);
  assert.deepEqual(lines(30), []);
  assert.deepEqual(lines(5), ["- Upkeep due (5 days old). Tell the person: `/honsha:upkeep` starts it."]);
});

test("it says that there are lessons, where there are, and names no topic", () => {
  assert.doesNotMatch(contextOf(), /lesson/i);
  const repository = joinedProject();
  commitFile(
    repository,
    "docs/lessons/build.md",
    "# Lessons: build\n\n## 2026-12-06\n\n- Symptom: a\n- Cause: b\n- Do: c\n",
  );
  const context = startContext(projectAt(repository), TODAY);
  assert.match(context, /^- Earlier work left lessons: `honsha lesson find` names their topics/m);
  assert.doesNotMatch(context, /build/);
});

test("it says which assessments are due, each by its own days, and nothing of them while the last ones are current", () => {
  const repository = joinedProject();
  const due = (profile: object, today = TODAY): string =>
    startContext({ root: repository, profile: { ...defaultProfile(), ...profile } }, today)
      .split("\n")
      .filter((line) => /assess/i.test(line))
      .join("\n");
  assert.match(due({}), /^- Assessment due: security \(never made\), quality \(never made\)\. Tell the person/);
  for (const kind of ["security", "quality"])
    commitFile(repository, `docs/${kind}/assessment.md`, "# A\n\n- Assessed: 2026-12-01\n- Commit: abcdef1\n");
  assert.equal(due({}), "");
  assert.match(due({}, "2027-02-01"), /^- Assessment due: security \(62 days old\)\. Tell the person/);
  assert.equal(due({ securityAssessmentDays: 90 }, "2027-02-01"), "");
  assert.match(due({ qualityAssessmentDays: 60 }, "2027-02-01"), /, quality \(62 days old\)\./);
  // With 0 days a project asks for no assessment.
  assert.equal(due({ qualityAssessmentDays: 0, securityAssessmentDays: 0 }, "2036-02-01"), "");
});
