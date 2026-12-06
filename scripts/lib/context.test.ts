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

test("the start context of a new project stays under its limit", () => {
  const context = startContext({
    profile: defaultProfile(),
    principles,
    guard: "current",
    lessons: NONE,
    assessment: NEVER,
  });
  assert.ok(context.length <= CONTEXT_LIMIT, `${context.length} characters, over ${CONTEXT_LIMIT}`);
});

test("it holds the principles under the plugin's own title", () => {
  const context = startContext({
    profile: defaultProfile(),
    principles,
    guard: "current",
    lessons: NONE,
    assessment: CURRENT,
  });
  assert.equal(context.match(/^# /gm)?.length, 1);
  assert.match(context, /^## First principles$/m);
  assert.match(context, /^11\. /m);
});

test("it names the project's branch, language and commands", () => {
  const profile = { ...defaultProfile(), defaultBranch: "trunk", language: "it", verify: ["npm run lint", "npm test"] };
  const context = startContext({ profile, principles, guard: "current", lessons: NONE, assessment: CURRENT });
  assert.match(context, /never push to `trunk`/);
  assert.match(context, /in the language `it`/);
  assert.match(context, /`honsha verify` checks the project: `npm run lint`, then `npm test`/);
  assert.match(context, /follow the skill `honsha:work`/);
});

test("it asks for the commands where none is set", () => {
  const context = startContext({
    profile: defaultProfile(),
    principles,
    guard: "current",
    lessons: NONE,
    assessment: CURRENT,
  });
  assert.match(context, /No command that checks the project is set/);
});

test("it says so where the guard is not in place, and only there", () => {
  const without = startContext({
    profile: defaultProfile(),
    principles,
    guard: "foreign",
    lessons: NONE,
    assessment: CURRENT,
  });
  const withGuard = startContext({
    profile: defaultProfile(),
    principles,
    guard: "placed",
    lessons: NONE,
    assessment: CURRENT,
  });
  assert.match(without, /pre-push guard is not in place/);
  assert.doesNotMatch(withGuard, /pre-push guard/);
});

test("it names the topics of the lessons, where there are lessons, and stays under its limit with them", () => {
  assert.doesNotMatch(
    startContext({ profile: defaultProfile(), principles, guard: "current", lessons: NONE, assessment: CURRENT }),
    /lesson/i,
  );
  const lessons = { project: ["auth", "build", "database", "deploy", "tests"], machine: ["git", "windows-shell"] };
  const context = startContext({
    profile: defaultProfile(),
    principles,
    guard: "current",
    lessons,
    assessment: CURRENT,
  });
  assert.match(
    context,
    /a work is shown its own as it opens, and `honsha lesson find <words>` looks further\. Topics of this project: auth, build, database, deploy, tests; of this machine: git, windows-shell\./,
  );
  assert.ok(context.length <= CONTEXT_LIMIT, `${context.length} characters, over ${CONTEXT_LIMIT}`);
});

test("it names the cards of the practice, the project's packs among them", () => {
  const context = startContext({
    profile: { ...defaultProfile(), packs: ["typescript", "node"] },
    principles,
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
  const input = { profile: defaultProfile(), principles, guard: "current" as const, lessons: NONE };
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
