import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assessmentLine,
  countedIn,
  dayOf,
  folderCounts,
  lastAssessment,
  parseAssessment,
  renderAssessmentPack,
  renderReport,
} from "./assessment.ts";
import type { ScanResult } from "./scan.ts";

const REPORT = "# Security assessment\n\n- Assessed: 2026-11-01\n- Commit: abcdef1234\n- Work: 0003-assessment\n";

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

/** An answer in the form of the quality assessor, which has no weak points. */
const QUALITY = [
  "assessment abcdef1",
  "",
  "## Summary",
  "",
  "Sound, with one rule in two places.",
  "",
  "## Findings",
  "",
  "1. [medium] src/price.js:12 — the rounding rule is written again in src/cart.js:40 (Code 6). To correct it: one function.",
  "",
  "## Not read",
  "",
  "none",
  "",
].join("\n");

const SCANS: ScanResult[] = [
  { what: "secrets", scanner: "gitleaks", state: "clean", detail: "no secret in the history", log: "C:/r/.git/x.json" },
  {
    what: "dependencies",
    scanner: "osv-scanner",
    state: "findings",
    detail: "1 finding (1 high)",
    log: "C:/r/.git/honsha/assessment/w/osv-scanner.json",
  },
];

const due = (security: string | null, quality: string | null, today: string): string[] =>
  assessmentLine(
    [
      { kind: "security", report: security, days: 30 },
      { kind: "quality", report: quality, days: 90 },
    ],
    today,
  );

test("a day is written as year, month and day", () => {
  assert.equal(dayOf(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("a report says when it was made and on which commit, and another text says nothing", () => {
  assert.deepEqual(lastAssessment(REPORT), {
    date: "2026-11-01",
    commit: "abcdef1234",
    work: "0003-assessment",
    whole: false,
  });
  assert.equal(lastAssessment(`${REPORT}\n## Findings\n\nnone\n`)?.whole, true);
  assert.equal(lastAssessment("# Notes\n"), null);
});

test("a report whose date is no day of the calendar is no report, for whoever reads it", () => {
  // A day that a month has not would be read as one of the next: the thirtieth of February as the second of March.
  for (const date of ["2026-13-45", "2026-02-30", "2026-00-10", "2025-02-29"]) {
    const report = REPORT.replace("2026-11-01", date);
    assert.equal(lastAssessment(report), null, date);
    assert.match(due(report, REPORT, "2026-11-02")[0] ?? "", /due: security \(never made\)\./, date);
  }
  assert.equal(lastAssessment(REPORT.replace("2026-11-01", "2024-02-29"))?.date, "2024-02-29");
});

test("no line is due while every last assessment is current", () => {
  assert.deepEqual(due(REPORT, REPORT, "2026-11-30"), []);
});

test("a line is due from the day an assessment stops being current, and names each one that is due with its age", () => {
  assert.deepEqual(due(REPORT, REPORT, "2026-12-01"), [
    "- Assessment due: security (30 days old). Tell the person: `/honsha:assessment` starts it.",
  ]);
  assert.match(due(REPORT, REPORT, "2027-02-01")[0] ?? "", /due: security \(92 days old\), quality \(92 days old\)\./);
});

test("a project that was never assessed, or whose report cannot be read, is said so, for each kind", () => {
  for (const report of [null, "# Notes\n"]) {
    assert.deepEqual(due(report, report, "2026-12-06"), [
      "- Assessment due: security (never made), quality (never made). Tell the person: `/honsha:assessment` starts it.",
    ]);
  }
  assert.match(due(REPORT, null, "2026-11-02")[0] ?? "", /due: quality \(never made\)\./);
});

test("the files are counted by the folders of the root, the fullest first", () => {
  assert.deepEqual(folderCounts(["src/a.ts", "src/lib/b.ts", "README.md", "docs/x.md", "src/c.ts", "LICENSE"]), [
    "- `src/` (3)",
    "- `.` (2)",
    "- `docs/` (1)",
  ]);
});

test("a folder whose name holds a control character, a double quote or a backslash is shown quoted", () => {
  const tracked = ["odd\u007f/a", "odd\u007f/b", "odd\u007f/c", 'we"ird/a', 'we"ird/b', "back\\slash/a", "tab\there/a"];
  assert.deepEqual(folderCounts([...tracked, "odd\u007f.md", "odd\u007f.txt", "odd\u007f.ts", "odd\u007f.js"]), [
    "- `.` (4)",
    '- `"odd\\u007f/"` (3)',
    '- `"we\\"ird/"` (2)',
    '- `"back\\\\slash/"` (1)',
    '- `"tab\\there/"` (1)',
  ]);
});

test("an assessor's answer gives its commit, its findings by severity and its sections", () => {
  const assessment = parseAssessment(ANSWER, "security");
  assert.equal(assessment.commit, "abcdef1");
  assert.deepEqual(assessment.findings, { critical: 0, high: 1, medium: 0, low: 1 });
  assert.match(assessment.body, /^## Summary\n/);
});

test("an answer in a code fence is read all the same", () => {
  assert.equal(parseAssessment(`\`\`\`\n${ANSWER}\`\`\`\n`, "security").commit, "abcdef1");
});

test("an answer that opens otherwise, or lacks a section of its kind, is refused", () => {
  assert.throws(
    () => parseAssessment(`Here is the report.\n${ANSWER}`, "security"),
    /an assessment opens with `assessment <commit>`/,
  );
  assert.throws(
    () => parseAssessment(ANSWER.replace("## Not read", "## Other"), "security"),
    /the security assessment lacks "## Not read"/,
  );
  // An assessment of quality has no weak points to list, and one of security does.
  assert.deepEqual(parseAssessment(QUALITY, "quality").findings, { critical: 0, high: 0, medium: 1, low: 0 });
  assert.throws(() => parseAssessment(QUALITY, "security"), /the security assessment lacks "## Weak points"/);
});

test("the report names what was assessed, what the scanners said without a path of the machine, and the sections", () => {
  const assessment = parseAssessment(ANSWER.replace("src/auth.js:4", "C:\\r\\src\\auth.js:4"), "security");
  const report = renderReport({
    kind: "security",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-assessment",
    assessment,
    scans: SCANS,
    root: "C:\\r",
    whole: true,
  });
  assert.match(
    report,
    /^# Security assessment\n\n- Assessed: 2026-12-06\n- Commit: abcdef1234567890\n- Work: 0006-assessment\n- Findings: 1 high, 1 low\n\n## Scans\n\n- secrets, gitleaks: no secret in the history\n- dependencies, osv-scanner: 1 finding \(1 high\)\n\n## Summary\n/,
  );
  assert.doesNotMatch(report, /C:[\\/]r/);
  assert.match(report, /1\. \[high\] src\\auth\.js:4/);
  assert.equal(countedIn(report), "1 high, 1 low");
  assert.deepEqual(lastAssessment(report), {
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-assessment",
    whole: true,
  });
});

test("a report of quality has its own title and no scans", () => {
  const report = renderReport({
    kind: "quality",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-assessment",
    assessment: parseAssessment(QUALITY, "quality"),
    scans: SCANS,
    root: "",
    whole: true,
  });
  assert.match(report, /^# Quality assessment\n\n- Assessed: 2026-12-06\n[\s\S]*- Findings: 1 medium\n\n## Summary\n/);
  assert.doesNotMatch(report, /## Scans|gitleaks/);
});

test("a report with no finding says none", () => {
  const assessment = parseAssessment(
    ANSWER.replace(/^\d\. \[.*$/gm, "").replace("## Findings\n", "## Findings\n\nnone"),
    "security",
  );
  const report = renderReport({
    kind: "security",
    date: "2026-12-06",
    commit: "abcdef1",
    work: "w",
    assessment,
    scans: [],
    root: "",
    whole: true,
  });
  assert.match(report, /^- Findings: none$/m);
  assert.equal(countedIn(report), "none");
});

test("the report that a public repository commits counts the findings and holds none of them", () => {
  const report = renderReport({
    kind: "security",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-assessment",
    assessment: parseAssessment(ANSWER, "security"),
    scans: SCANS,
    root: "",
    whole: false,
  });
  assert.match(report, /^- Findings: 1 high, 1 low$/m);
  assert.match(report, /^- secrets, gitleaks: no secret in the history$/m);
  assert.match(report, /^## Findings not committed$/m);
  assert.match(report, /`assessment\/0006-assessment\/security-report\.md`/);
  assert.doesNotMatch(report, /auth\.js|log\.js|## Summary|## Weak points/);
  assert.deepEqual(lastAssessment(report), {
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "0006-assessment",
    whole: false,
  });
});

/** The Summary of the report of quality that an answer with this Summary gives, as the report lays it out. */
function summaryOf(summary: string): string {
  const sections = ["## Summary", summary, "## Findings", "none", "## Not read", "none"];
  const answer = ["assessment abcdef1", ...sections].join("\n\n");
  const report = renderReport({
    kind: "quality",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    work: "w",
    assessment: parseAssessment(answer, "quality"),
    scans: [],
    root: "",
    whole: true,
  });
  assert.match(report, /\n\n## Findings\n\nnone\n\n## Not read\n\nnone\n$/);
  return report.slice(report.indexOf("## Summary\n\n") + "## Summary\n\n".length, report.indexOf("\n\n## Findings"));
}

/** The lines of a text that hold anything, without the spaces around them: its words, line by line. */
const wordsOf = (text: string): string[] =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");

test("a list that follows a line of text has a blank line before it, as the first report of quality needed", () => {
  // The two places where the plugin's first assessment failed the format check, as its assessor wrote them.
  assert.equal(
    summaryOf("The shortfalls are structural:\n- The gates live in two functions.\n- The layering is not the code's."),
    "The shortfalls are structural:\n\n- The gates live in two functions.\n- The layering is not the code's.",
  );
  assert.equal(summaryOf("To judge:\n1. one\n2. two"), "To judge:\n\n1. one\n2. two");
  // A list of another mark is another list.
  assert.equal(summaryOf("- a\n- b\n1. c\n2) d\n* e\n+ f"), "- a\n- b\n\n1. c\n\n2) d\n\n* e\n\n+ f");
});

test("a line of text right after a list is a paragraph of its own", () => {
  assert.equal(summaryOf("- a\n- b\nI would correct a first."), "- a\n- b\n\nI would correct a first.");
  assert.equal(summaryOf("1. a\n   more of a\nAfter."), "1. a\n   more of a\n\nAfter.");
});

test("a heading and a fenced block have a blank line around them, and blank lines never come two together", () => {
  assert.equal(
    summaryOf("Text\n### Detail\nMore\n\n\n\nText\n```ts\nconst a = 1;\n```\nAfter\n~~~\nx\n~~~"),
    "Text\n\n### Detail\n\nMore\n\nText\n\n```ts\nconst a = 1;\n```\n\nAfter\n\n~~~\nx\n~~~",
  );
});

test("no line of the report ends with a space or a tab, in a fenced block or out of it", () => {
  assert.equal(summaryOf("Text  \n- a\t\n```\ncode \n```"), "Text\n\n- a\n\n```\ncode\n```");
});

test("a fenced block keeps its lines and its blank lines, at any indent", () => {
  const fenced = "```\n- a\nText\n## not a heading\n\n\nend\n```";
  assert.equal(summaryOf(`Text\n\n${fenced}\n\nAfter`), `Text\n\n${fenced}\n\nAfter`);
  const inItem = "1. a\n   ````\n   x\n\n\n   ```\n   ````\n2. b";
  assert.equal(summaryOf(inItem), inItem);
});

test("a line that opens with code in backticks is no fence, and the lines after it are laid out", () => {
  assert.equal(summaryOf("```x``` is the mark.\n- a\n- b"), "```x``` is the mark.\n\n- a\n- b");
});

test("what is laid out already is kept as it is: a list nested under its item's text, an item of many paragraphs", () => {
  const nested = [
    "1. [medium] a.ts:1 — what is wrong:",
    "   - the first place",
    "   - the second place",
    "",
    "   To correct it: one function.",
    "",
    "2. [low] b.ts:2 — less.",
    "3. [low] c.ts:3 — least.",
    "",
    "A paragraph, a [link](x), `code` and **strong** words.",
  ].join("\n");
  assert.equal(summaryOf(nested), nested);
});

test("the report says every word of the answer, line by line, and lays out only the blank lines and the line ends", () => {
  const messy = "Text:  \n- a\n- b\nAfter.\n### H\n\n\n\n```\nx \n```\nEnd\n1. c\n   - d\ne";
  assert.deepEqual(wordsOf(summaryOf(messy)), wordsOf(messy));
});

const LAST = { date: "2026-11-01", commit: "1234567", work: "0003-assessment", whole: true };
const PACK = { work: "0006-assessment", head: "abcdef1234567890", defaultBranch: "main" };

test("the pack says so where the last report's findings were not committed and are not on this machine", () => {
  const pack = renderAssessmentPack({
    ...PACK,
    kind: "security",
    language: "en",
    tracked: [],
    scans: [],
    accepted: [],
    sensitive: [],
    last: { ...LAST, whole: false, readAt: null },
    cards: [],
  });
  assert.match(
    pack,
    /^- The last assessment: made on 2026-11-01 on commit 1234567\. Its findings were not committed and are not on this machine: /m,
  );
});

test("the pack of security names the commit, the scans with their logs, the folders, the sensitive files and the cards", () => {
  const pack = renderAssessmentPack({
    ...PACK,
    kind: "security",
    language: "it",
    tracked: ["src/auth.js", "README.md"],
    scans: SCANS,
    accepted: ["ip 2.0.1, GHSA-1 (high): no version corrects it. The person: we keep it"],
    sensitive: ["authentication, sessions or permissions: src/auth.js"],
    last: { ...LAST, readAt: "docs/security/assessment.md" },
    cards: ["# Security\n\nWhen: always.\n"],
  });
  assert.match(
    pack,
    /\n## Vulnerable dependencies that the person took\n\nFrom the profile's `acceptedVulnerabilities`, as each stands against the scan of the dependencies\.\n\n- ip 2\.0\.1, GHSA-1 \(high\): no version corrects it\. The person: we keep it\n\n## Files that their path marks as sensitive\n/,
  );
  assert.doesNotMatch(
    renderAssessmentPack({
      ...PACK,
      kind: "security",
      language: "en",
      tracked: [],
      scans: SCANS,
      accepted: [],
      sensitive: [],
      last: null,
      cards: [],
    }),
    /that the person took/,
  );
  assert.match(pack, /^# Assessment pack: 0006-assessment, security\n\n- Commit: abcdef1234567890, the tip of `main`/);
  assert.match(pack, /- The last assessment: `docs\/security\/assessment\.md`, made on 2026-11-01 on commit 1234567/);
  assert.match(pack, /- The language of the report's text: `it`\./);
  assert.match(pack, /- dependencies, osv-scanner: 1 finding \(1 high\): `C:\/r\/\.git\/honsha/);
  assert.match(pack, /## Files by folder\n\n- `\.` \(1\)\n- `src\/` \(1\)\n/);
  assert.match(pack, /- authentication, sessions or permissions: src\/auth\.js/);
  assert.match(pack, /^## Card: Security$/m);
  assert.doesNotMatch(pack, /First principles|When to consider what/);
});

test("the pack of quality names the checks and carries the principles, when to consider what and the cards, and no scan", () => {
  const pack = renderAssessmentPack({
    ...PACK,
    kind: "quality",
    language: "en",
    tracked: ["src/price.js"],
    last: null,
    checks: ["pnpm test", "pnpm lint"],
    principles: "# First principles\n\n1. Correctness first.\n",
    index: "# When to consider what\n\n## The shape of the system\n\n- A new store.\n",
    cards: ["# Code\n\nWhen: always.\n"],
  });
  assert.match(pack, /^# Assessment pack: 0006-assessment, quality$/m);
  assert.match(pack, /^- The project's checks, which nobody ran for you: `pnpm test`, `pnpm lint`$/m);
  assert.match(pack, /^- The last assessment: none, this is the first$/m);
  assert.match(pack, /^## First principles\n\n1\. Correctness first\.$/m);
  assert.match(pack, /^## When to consider what\n\n### The shape of the system$/m);
  assert.match(pack, /^## Card: Code$/m);
  assert.doesNotMatch(pack, /## Scans|sensitive/);
  assert.match(
    renderAssessmentPack({
      ...PACK,
      kind: "quality",
      language: "en",
      tracked: [],
      last: null,
      checks: [],
      principles: "",
      index: "",
      cards: [],
    }),
    /^- The project's checks, which nobody ran for you: none is set$/m,
  );
});
