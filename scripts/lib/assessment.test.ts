import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessmentLine,
  dayOf,
  folderCounts,
  lastAssessment,
  parseAssessment,
  renderAssessmentPack,
  renderReport,
} from "./assessment.ts";
import type { ScanResult } from "./scan.ts";

const REPORT =
  "# Security assessment\n\n- Assessed: 2026-11-01\n- Commit: abcdef1234\n- Work: 0003-security-assessment\n";

const ANSWER = [
  "assessment abcdef1",
  "",
  "## Summary",
  "",
  "A small library with no input from outside.",
  "",
  "## Findings",
  "",
  "1. [high] src/auth.js:4 — a caller reads another's record. To close it: check the owner.",
  "2. [low] src/log.js:9 — the log holds the request's address.",
  "",
  "## Weak points",
  "",
  "none",
  "",
  "## False alarms",
  "",
  "none",
  "",
  "## Not read",
  "",
  "No scan read the history for secrets.",
  "",
].join("\n");

const SCANS: ScanResult[] = [
  { what: "secrets", scanner: "gitleaks", state: "clean", detail: "no secret in the history", log: "C:/r/.git/x.json" },
  {
    what: "dependencies",
    scanner: "npm audit (package-lock.json)",
    state: "findings",
    detail: "1 finding (1 high)",
    log: "C:/r/.git/honsha/security/w/npm-audit-1.log",
  },
];

test("a day is written as year, month and day", () => {
  assert.equal(dayOf(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("a report says when it was made and on which commit, and another text says nothing", () => {
  assert.deepEqual(lastAssessment(REPORT), {
    date: "2026-11-01",
    commit: "abcdef1234",
    work: "0003-security-assessment",
    whole: false,
  });
  assert.equal(lastAssessment(`${REPORT}\n## Findings\n\nnone\n`)?.whole, true);
  assert.equal(lastAssessment("# Notes\n"), null);
});

test("no line is due while the last assessment is current", () => {
  assert.deepEqual(assessmentLine(REPORT, "2026-11-30", 30), []);
});

test("a line is due from the day the last assessment stops being current, with its age", () => {
  assert.match(assessmentLine(REPORT, "2026-12-01", 30)[0] ?? "", /is 30 days old, and one stays current for 30/);
  assert.match(assessmentLine(REPORT, "2026-12-06", 30)[0] ?? "", /is 35 days old/);
});

test("a project that was never assessed, or whose report cannot be read, is said so", () => {
  for (const report of [null, "# Notes\n"]) {
    assert.deepEqual(assessmentLine(report, "2026-12-06", 30), [
      "- The project's security was never assessed: tell the person, who starts one with `/honsha:security-assessment`.",
    ]);
  }
});

test("the files are counted by the folders of the root, the fullest first", () => {
  assert.deepEqual(folderCounts(["src/a.ts", "src/lib/b.ts", "README.md", "docs/x.md", "src/c.ts", "LICENSE"]), [
    "- `src/` (3)",
    "- `.` (2)",
    "- `docs/` (1)",
  ]);
});

test("an assessor's answer gives its commit, its findings by severity and its sections", () => {
  const assessment = parseAssessment(ANSWER);
  assert.equal(assessment.commit, "abcdef1");
  assert.deepEqual(assessment.findings, { critical: 0, high: 1, medium: 0, low: 1 });
  assert.match(assessment.body, /^## Summary\n/);
});

test("an answer in a code fence is read all the same", () => {
  assert.equal(parseAssessment(`\`\`\`\n${ANSWER}\`\`\`\n`).commit, "abcdef1");
});

test("an answer that opens otherwise, or lacks a section, is refused", () => {
  assert.throws(
    () => parseAssessment(`Here is the report.\n${ANSWER}`),
    /an assessment opens with `assessment <commit>`/,
  );
  assert.throws(() => parseAssessment(ANSWER.replace("## Not read", "## Other")), /the assessment lacks "## Not read"/);
});

test("the report names what was assessed, what the scanners said without a path of the machine, and the sections", () => {
  const assessment = parseAssessment(ANSWER.replace("src/auth.js:4", "C:\\r\\src\\auth.js:4"));
  const report = renderReport({
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-security-assessment",
    assessment,
    scans: SCANS,
    root: "C:\\r",
    whole: true,
  });
  assert.match(
    report,
    /^# Security assessment\n\n- Assessed: 2026-12-06\n- Commit: abcdef1234567890\n- Work: 0006-security-assessment\n- Findings: 1 high, 1 low\n\n## Scans\n\n- secrets, gitleaks: no secret in the history\n- dependencies, npm audit \(package-lock\.json\): 1 finding \(1 high\)\n\n## Summary\n/,
  );
  assert.doesNotMatch(report, /C:[\\/]r/);
  assert.match(report, /1\. \[high\] src\\auth\.js:4/);
  assert.deepEqual(lastAssessment(report), {
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-security-assessment",
    whole: true,
  });
});

test("a report with no finding says none", () => {
  const assessment = parseAssessment(
    ANSWER.replace(/^\d\. \[.*$/gm, "").replace("## Findings\n", "## Findings\n\nnone"),
  );
  const report = renderReport({
    date: "2026-12-06",
    commit: "abcdef1",
    work: "w",
    assessment,
    scans: [],
    root: "",
    whole: true,
  });
  assert.match(report, /^- Findings: none$/m);
});

test("the report that a public repository commits counts the findings and holds none of them", () => {
  const report = renderReport({
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-security-assessment",
    assessment: parseAssessment(ANSWER),
    scans: SCANS,
    root: "",
    whole: false,
  });
  assert.match(report, /^- Findings: 1 high, 1 low$/m);
  assert.match(report, /^- secrets, gitleaks: no secret in the history$/m);
  assert.match(report, /^## Findings not committed$/m);
  assert.match(report, /`security\/0006-security-assessment\/report\.md`/);
  assert.doesNotMatch(report, /auth\.js|log\.js|## Summary|## Weak points/);
  assert.deepEqual(lastAssessment(report), {
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-security-assessment",
    whole: false,
  });
});

const LAST = { date: "2026-11-01", commit: "1234567", work: "0003-security-assessment", whole: true };

test("the pack says so where the last report's findings were not committed and are not on this machine", () => {
  const pack = renderAssessmentPack({
    work: "0006-security-assessment",
    head: "abcdef1234567890",
    defaultBranch: "main",
    language: "en",
    tracked: [],
    scans: [],
    sensitive: [],
    last: { ...LAST, whole: false, readAt: null },
    cards: [],
  });
  assert.match(
    pack,
    /^- The last assessment: made on 2026-11-01 on commit 1234567\. Its findings were not committed and are not on this machine: /m,
  );
});

test("the pack names the commit, the scans with their logs, the folders, the sensitive files and the cards", () => {
  const pack = renderAssessmentPack({
    work: "0006-security-assessment",
    head: "abcdef1234567890",
    defaultBranch: "main",
    language: "it",
    tracked: ["src/auth.js", "README.md"],
    scans: SCANS,
    sensitive: ["authentication, sessions or permissions: src/auth.js"],
    last: { ...LAST, readAt: "docs/security/assessment.md" },
    cards: ["# Security\n\nWhen: always.\n"],
  });
  assert.match(pack, /^# Assessment pack: 0006-security-assessment\n\n- Commit: abcdef1234567890, the tip of `main`/);
  assert.match(pack, /- The last assessment: `docs\/security\/assessment\.md`, made on 2026-11-01 on commit 1234567/);
  assert.match(pack, /- The language of the report's text: `it`\./);
  assert.match(pack, /- dependencies, npm audit \(package-lock\.json\): 1 finding \(1 high\): `C:\/r\/\.git\/honsha/);
  assert.match(pack, /## Files by folder\n\n- `\.` \(1\)\n- `src\/` \(1\)\n/);
  assert.match(pack, /- authentication, sessions or permissions: src\/auth\.js/);
  assert.match(pack, /^## Card: Security$/m);
});
