import assert from "node:assert/strict";
import { test } from "node:test";
import { dayOf } from "../../base/days.ts";
import { defaultProfile } from "../../base/profile.ts";
import { heldBecause } from "../../base/readers.ts";
import { temporaryFolder } from "../../base/testing.ts";
import {
  countedIn,
  folderCounts,
  lastAssessment,
  parseAssessment,
  renderAssessmentPack,
  renderReport,
  saysNone,
} from "./assessment.ts";
import { assessmentLine } from "./due.ts";
import { assessorsOn } from "./reports.ts";

const REPORT = "# Security assessment\n\n- Assessed: 2026-11-01\n- Commit: abcdef1234\n- Change: 0003-assessment\n";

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

/** What the scanners said, as the report has it. */
const SCANS = ["secrets, gitleaks: no secret in the history", "dependencies, osv-scanner: 1 finding (1 high)"];

const PROJECT = { root: temporaryFolder(), profile: defaultProfile() };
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
  "## Security",
  "",
  "none",
  "",
  "## Not read",
  "",
  "none",
  "",
].join("\n");

const [SECURITY_KIND, QUALITY_KIND] = [
  { kind: "security", headings: ["Summary", "Findings", "Weak points", "Not read"] },
  { kind: "quality", headings: ["Summary", "Findings", "Security", "Not read"] },
];

const due = (security: string | null, quality: string | null, today: string): string[] => {
  const texts = new Map([
    ["security", security],
    ["quality", quality],
  ]);
  const standings = assessorsOn(PROJECT).map((assessor) => {
    const text = texts.get(assessor.kind) ?? null;
    const said = text === null ? null : lastAssessment(text);
    return { assessor, last: text === null || said === null ? null : { ...said, text } };
  });
  return assessmentLine(PROJECT, standings, today);
};

/** Why a repository whose profile says `public` commits no finding of its security. */
const PUBLIC = heldBecause(true, undefined);

test("a day is written as year, month and day", () => {
  assert.equal(dayOf(new Date(2026, 0, 5, 23, 59)), "2026-01-05");
});

test("a report says when it was made and on which commit, and another text says nothing", () => {
  assert.deepEqual(lastAssessment(REPORT), {
    date: "2026-11-01",
    commit: "abcdef1234",
    change: "0003-assessment",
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
    "Assessment due: security (30 days old). Tell the person: `/honsha:assessment` starts it.",
  ]);
  assert.match(due(REPORT, REPORT, "2027-02-01")[0] ?? "", /due: security \(92 days old\), quality \(92 days old\)\./);
});

test("a project that was never assessed, or whose report cannot be read, is said so, for each kind", () => {
  for (const report of [null, "# Notes\n"]) {
    assert.deepEqual(due(report, report, "2026-12-06"), [
      "Assessment due: security (never made), quality (never made). Tell the person: `/honsha:assessment` starts it.",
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
  const assessment = parseAssessment(ANSWER, SECURITY_KIND);
  assert.equal(assessment.commit, "abcdef1");
  assert.deepEqual(assessment.findings, { critical: 0, high: 1, medium: 0, low: 1 });
  assert.match(assessment.body, /^## Summary\n/);
});

test("an answer in a code fence is read all the same", () => {
  assert.equal(parseAssessment(`\`\`\`\n${ANSWER}\`\`\`\n`, SECURITY_KIND).commit, "abcdef1");
});

test("an answer that opens otherwise, or lacks a section of its kind, is refused", () => {
  assert.throws(
    () => parseAssessment(`Here is the report.\n${ANSWER}`, SECURITY_KIND),
    /an assessment opens with `assessment <commit>`/,
  );
  assert.throws(
    () => parseAssessment(ANSWER.replace("## Not read", "## Other"), SECURITY_KIND),
    /the security assessment lacks "## Not read"/,
  );
  // An assessment of quality has no weak points to list, and one of security does.
  assert.deepEqual(parseAssessment(QUALITY, QUALITY_KIND).findings, { critical: 0, high: 0, medium: 1, low: 0 });
  assert.throws(() => parseAssessment(QUALITY, SECURITY_KIND), /the security assessment lacks "## Weak points"/);
});

test("the report names what was assessed, what the scanners said without a path of the machine, and the sections", () => {
  const assessment = parseAssessment(ANSWER.replace("src/auth.js:4", "C:\\r\\src\\auth.js:4"), SECURITY_KIND);
  const report = renderReport({
    title: "Security assessment",
    kind: "security",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    change: "0006-assessment",
    assessment,
    measured: SCANS,
    folders: ["C:\\r"],
    held: null,
  });
  assert.match(
    report,
    /^# Security assessment\n\n- Assessed: 2026-12-06\n- Commit: abcdef1234567890\n- Change: 0006-assessment\n- Findings: 1 high, 1 low\n\n## Scans\n\n- secrets, gitleaks: no secret in the history\n- dependencies, osv-scanner: 1 finding \(1 high\)\n\n## Summary\n/,
  );
  assert.doesNotMatch(report, /C:[\\/]r/);
  assert.match(report, /1\. \[high\] src\\auth\.js:4/);
  assert.equal(countedIn(report), "1 high, 1 low");
  assert.deepEqual(lastAssessment(report), {
    date: "2026-12-06",
    commit: "abcdef1234567890",
    change: "0006-assessment",
    whole: true,
  });
});

test("a report that is held back says nothing of the scans either: a rule that says which key is in the history is a finding", () => {
  const report = renderReport({
    title: "Security assessment",
    kind: "security",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    change: "0006-assessment",
    assessment: parseAssessment(QUALITY, QUALITY_KIND),
    measured: ["secrets, gitleaks: 1 finding, by the rule aws-access-token"],
    folders: [],
    held: "anyone can read this repository",
  });
  assert.match(report, /- Findings: 1 medium\n\n## Findings not committed\n/);
  assert.doesNotMatch(report, /aws|gitleaks/);
});

test("a report of quality has its own title and no scans", () => {
  const report = renderReport({
    title: "Quality assessment",
    kind: "quality",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    change: "0006-assessment",
    assessment: parseAssessment(QUALITY, QUALITY_KIND),
    measured: [],
    folders: [],
    held: null,
  });
  assert.match(report, /^# Quality assessment\n\n- Assessed: 2026-12-06\n[\s\S]*- Findings: 1 medium\n\n## Summary\n/);
  assert.doesNotMatch(report, /## Scans|gitleaks/);
});

test("a report with no finding says none", () => {
  const assessment = parseAssessment(
    ANSWER.replace(/^\d\. \[.*$/gm, "").replace("## Findings\n", "## Findings\n\nnone"),
    SECURITY_KIND,
  );
  const report = renderReport({
    title: "Security assessment",
    kind: "security",
    date: "2026-12-06",
    commit: "abcdef1",
    change: "w",
    assessment,
    measured: [],
    folders: [],
    held: null,
  });
  assert.match(report, /^- Findings: none$/m);
  assert.equal(countedIn(report), "none");
});

test("the report that a public repository commits counts the findings and holds none of them", () => {
  const report = renderReport({
    title: "Security assessment",
    kind: "security",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    change: "0006-assessment",
    assessment: parseAssessment(ANSWER, SECURITY_KIND),
    measured: SCANS,
    folders: [],
    held: PUBLIC,
  });
  assert.match(report, /^- Findings: 1 high, 1 low$/m);
  assert.match(report, /^## Findings not committed$/m);
  assert.match(report, /`assessment\/0006-assessment\/security-report\.md`/);
  assert.doesNotMatch(report, /auth\.js|log\.js|## Summary|## Weak points/);
  assert.deepEqual(lastAssessment(report), {
    date: "2026-12-06",
    commit: "abcdef1234567890",
    change: "0006-assessment",
    whole: false,
  });
});

/** The Summary of the report of quality that an answer with this Summary gives, as the report lays it out. */
function summaryOf(summary: string): string {
  const sections = ["## Summary", summary, "## Findings", "none", "## Security", "none", "## Not read", "none"];
  const answer = ["assessment abcdef1", ...sections].join("\n\n");
  const report = renderReport({
    title: "Quality assessment",
    kind: "quality",
    date: "2026-12-06",
    commit: "abcdef1234567890",
    change: "w",
    assessment: parseAssessment(answer, QUALITY_KIND),
    measured: [],
    folders: [],
    held: null,
  });
  assert.match(report, /\n\n## Findings\n\nnone\n\n## Security\n\nnone\n\n## Not read\n\nnone\n$/);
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

const LAST = { date: "2026-11-01", commit: "1234567", change: "0003-assessment", whole: true };
const PACK = {
  name: "0006-assessment",
  kind: "security",
  head: "abcdef1234567890",
  defaultBranch: "main",
  language: "en",
  tracked: [],
  last: null,
  own: [],
  cards: [],
};

test("the pack says so where the last report's findings were not committed and are not on this machine", () => {
  assert.match(
    renderAssessmentPack({ ...PACK, last: { ...LAST, whole: false, readAt: null } }),
    /^- The last assessment: made on 2026-11-01 on commit 1234567\. Its findings were not committed and are not on this machine: /m,
  );
});

test("the pack names the commit, the last report, the folders, what is the assessor's own and the cards", () => {
  const pack = renderAssessmentPack({
    ...PACK,
    language: "it",
    tracked: ["src/auth.js", "README.md"],
    last: { ...LAST, readAt: "docs/security/assessment.md" },
    own: ["## Scans", "", "- one", ""],
    cards: ["# Security\n\nWhen: always.\n"],
  });
  assert.match(
    pack,
    /^# Assessment pack: 0006-assessment, security\n\n- Commit: abcdef1234567890, where the project stood when the assessment began/,
  );
  assert.match(pack, /- The last assessment: `docs\/security\/assessment\.md`, made on 2026-11-01 on commit 1234567/);
  assert.match(pack, /- The language of the report's text: `it`\./);
  assert.match(pack, /## Files by folder\n\n- `\.` \(1\)\n- `src\/` \(1\)\n\n## Scans\n\n- one\n\n## Card: Security\n/);
  assert.match(renderAssessmentPack(PACK), /^- The last assessment: none, this is the first$/m);
});

test("what a report counts is read in no more time on a long line, and a line that counts nothing is none", () => {
  const start = performance.now();
  assert.match(countedIn(`- Findings: 1 low${" ".repeat(200_000)}x\n`), /^1 low .*x$/);
  assert.ok(performance.now() - start < 2000);
  assert.equal(countedIn("- Findings: 2 high  \r\n"), "2 high");
  assert.equal(countedIn("- Findings:   \n"), "none");
});

test("what an assessor sees for this machine alone is in no part of the committed report, however it writes it", () => {
  const kind = { ...QUALITY_KIND, unsaid: "Security" };
  const seen = "1. [high] src/auth.js:4 — anyone reads another's record.";
  const twice = QUALITY.replace("## Security\n\nnone", `## Security\n\n${seen}\n\n## security \n\n${seen}`);
  const assessment = parseAssessment(twice, kind);
  assert.deepEqual(assessment.findings, { critical: 0, high: 0, medium: 1, low: 0 });
  const written = { title: "Quality assessment", kind: "quality", date: "2026-12-06", commit: "abcdef1", change: "w" };
  const report = renderReport({ ...written, assessment, measured: [], folders: [], held: null, unsaid: "Security" });
  assert.doesNotMatch(report, /auth\.js|high/);
  assert.match(report, /\n\n## Not read\n\nnone\n$/);
  // The report that stays on the machine holds it, and the person is sent there wherever it does not say "none".
  const whole = (each: string, folders: string[] = []): string =>
    renderReport({ ...written, assessment: parseAssessment(each, kind), measured: [], folders, held: null });
  assert.ok(whole(twice).includes(seen));
  assert.ok(!saysNone(whole(twice), "Security"));
  assert.ok(saysNone(whole(QUALITY), "Security"));
  // A folder that is taken off a line may leave the mark of a block: the section is out of the report by then.
  const folder = twice.replace("Sound,", "/a/project/```\nSound,");
  const stripped = renderReport({
    ...written,
    assessment: parseAssessment(folder, kind),
    measured: [],
    folders: ["/a/project"],
    held: null,
    unsaid: "Security",
  });
  assert.match(stripped, /^```$/m);
  assert.doesNotMatch(stripped, /auth\.js|high/);
  assert.ok(!saysNone(whole(folder, ["/a/project"]), "Security"));
  // A block that nothing closes would take the section in with what comes before it, also after a carriage return alone.
  for (const open of ["```", "~~~", "Sound.\r```"])
    assert.throws(
      () => parseAssessment(twice.replace("Sound,", `${open}\nSound,`), kind),
      /^Error: the quality assessment lacks "## Findings", "## Security", "## Not read"$/,
    );
});
