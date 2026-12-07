import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { CONTEXT_LIMIT, startContext } from "./context.ts";
import { PLUGIN_ROOT } from "./paths.ts";
import { defaultProfile } from "./profile.ts";

const principles = readFileSync(join(PLUGIN_ROOT, "core", "first-principles.md"), "utf8");
const NONE = { project: [], machine: [] };
const TODAY = "2026-12-06";
const REPORT = "# Security assessment\n\n- Assessed: 2026-12-01\n- Commit: abcdef1\n";
const CURRENT = { reports: { security: REPORT, quality: REPORT }, today: TODAY };
const NEVER = { reports: { security: null, quality: null }, today: TODAY };

/** The context of a project whose profile is all defaults, with nothing to say of its guard, lessons or assessments. */
const plain = (): string =>
  startContext({
    profile: defaultProfile(),
    principles,
    packs: [],
    guard: "current",
    lessons: NONE,
    assessment: CURRENT,
  });

test("the start context of a new project stays under its limit", () => {
  const context = startContext({
    profile: defaultProfile(),
    principles,
    packs: [],
    guard: "current",
    lessons: NONE,
    assessment: NEVER,
  });
  assert.ok(context.length <= CONTEXT_LIMIT, `${context.length} characters, over ${CONTEXT_LIMIT}`);
});

test("it holds the principles under the plugin's own title", () => {
  const context = plain();
  assert.equal(context.match(/^# /gm)?.length, 1);
  assert.match(context, /^## First principles$/m);
  assert.match(context, /^11\. /m);
});

test("it names the project's branch and language, and the command that runs its checks without listing them", () => {
  const profile = {
    ...defaultProfile(),
    defaultBranch: "trunk",
    language: "it",
    verify: ["pnpm run lint", "pnpm test"],
  };
  const context = startContext({
    profile,
    principles,
    packs: [],
    guard: "current",
    lessons: NONE,
    assessment: CURRENT,
  });
  assert.match(context, /never push to `trunk`/);
  assert.match(context, /in the language `it`/);
  assert.match(context, /^- `honsha verify` runs the project's checks\.$/m);
  assert.doesNotMatch(context, /npm/);
  assert.match(context, /follow the skill `honsha:work`/);
  // However many commands the profile names, the context weighs the same.
  const longer = { ...profile, verify: [...profile.verify, "pnpm run build", "pnpm run e2e"] };
  assert.equal(
    startContext({ profile: longer, principles, packs: [], guard: "current", lessons: NONE, assessment: CURRENT })
      .length,
    context.length,
  );
});

test("it asks for the commands where none is set", () => {
  const context = plain();
  assert.match(context, /No command that checks the project is set/);
});

test("the start context of a full project, with every line that can enter it, stays under its limit", () => {
  const context = startContext({
    profile: { ...defaultProfile(), verify: ["pnpm check", "node --test"], packs: ["typescript", "node"] },
    principles,
    packs: ["typescript", "node"],
    guard: "foreign",
    lessons: { project: ["auth", "build", "database", "deploy", "tests"], machine: ["git", "windows-shell"] },
    // Both reports are old, which is the longest that the line of the assessments gets.
    assessment: { reports: CURRENT.reports, today: "2027-06-01" },
  });
  assert.match(context, /lessons, of this project and of this machine: /);
  assert.match(context, /^- Assessment due: security \(182 days old, current for 30\), quality \(182 days old/m);
  assert.ok(context.length <= CONTEXT_LIMIT, `${context.length} characters, over ${CONTEXT_LIMIT}`);
});

test("a guard that is not in place adds nothing, and a folder that is no repository is said", () => {
  const input = { profile: defaultProfile(), principles, packs: [], lessons: NONE, assessment: CURRENT };
  assert.equal(startContext({ ...input, guard: "foreign" }), startContext({ ...input, guard: "current" }));
  assert.match(startContext({ ...input, guard: "not-a-repository" }), /not a git repository: tell the person/);
});

test("it says that there are lessons, where there are, and names no topic", () => {
  const input = { profile: defaultProfile(), principles, packs: [], guard: "current" as const, assessment: CURRENT };
  assert.doesNotMatch(startContext({ ...input, lessons: NONE }), /lesson/i);
  const context = startContext({ ...input, lessons: { project: ["auth", "build"], machine: [] } });
  assert.match(context, /^- Earlier work left lessons, of this project: `honsha lesson find` names their topics/m);
  assert.doesNotMatch(context, /auth|build/);
});

test("it names the cards of the practice, and among them the packs of the project that the machine has", () => {
  const context = startContext({
    // The profile names a third pack, which this machine lacks: its card cannot be printed here, and is not named.
    profile: { ...defaultProfile(), packs: ["typescript", "node", "python"] },
    principles,
    packs: ["typescript", "node"],
    guard: "current",
    lessons: NONE,
    assessment: CURRENT,
  });
  assert.match(
    context,
    /`honsha topics` says when to consider what, and prints the cards of the practice: code, security, typescript, node\./,
  );
});

test("it says which assessments are due, each by its own days, and nothing of them while the last ones are current", () => {
  const input = { profile: defaultProfile(), principles, packs: [], guard: "current" as const, lessons: NONE };
  assert.doesNotMatch(startContext({ ...input, assessment: CURRENT }), /assess/i);
  assert.match(
    startContext({ ...input, assessment: NEVER }),
    /^- Assessment due: security \(never made\), quality \(never made\)\. Tell the person/m,
  );
  const old = { reports: CURRENT.reports, today: "2027-02-01" };
  assert.match(
    startContext({ ...input, assessment: old }),
    /^- Assessment due: security \(62 days old, current for 30\)\. Tell the person/m,
  );
  const patient = { ...input, profile: { ...defaultProfile(), securityAssessmentDays: 90 } };
  assert.doesNotMatch(startContext({ ...patient, assessment: old }), /assess/i);
  const eager = { ...input, profile: { ...defaultProfile(), qualityAssessmentDays: 60 } };
  assert.match(startContext({ ...eager, assessment: old }), /, quality \(62 days old, current for 60\)\./);
});
