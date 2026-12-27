import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  askedChanges,
  askedProblems,
  checkSlug,
  closeWork,
  highestNumber,
  isApproved,
  isClosed,
  momentOf,
  momentTime,
  nameOfBranch,
  parseWork,
  pullRequestText,
  raiseLane,
  removeSection,
  renderWork,
  reopenWork,
  replaceSection,
  titleOfSlug,
  workName,
  workProblems,
} from "./work-file.ts";
import { test } from "node:test";

const template = readFileSync(join(import.meta.dirname, "work.md"), "utf8");

function fresh(lane: string): string {
  return renderWork(template, {
    number: "0007",
    title: "Add login",
    lane,
    branch: "work/0007-add-login",
    opened: "2026-12-06T09:00+01:00",
  });
}

/** A work's file with everything written that a person and a session write. */
function complete(lane: string): string {
  return [
    "# 0007 Add login",
    "",
    `- Lane: ${lane}`,
    "- Status: open",
    "- Branch: work/0007-add-login",
    "- Opened: 2026-12-06",
    "",
    "## Intent",
    "",
    "> Let people log in with their e-mail.",
    "",
    "## Scope",
    "",
    "In:",
    "",
    "- the login form",
    "",
    "## Acceptance criteria",
    "",
    "1. A person with an account logs in.",
    "",
    "## Plan",
    "",
    "Add the form, then the session.",
    "",
    'Approved: "ok, go" (2026-12-06)',
    "",
    "## Outcome",
    "",
    "### What changed",
    "",
    "People log in.",
    "",
    "### Deviations",
    "",
    "none",
    "",
    "### Left over",
    "",
    "nothing",
    "",
    "### Verification",
    "",
    "<written by `honsha work close`>",
    "",
  ].join("\n");
}

test("a name is a number of four digits or more and a slug, and a branch gives its work's name back", () => {
  assert.equal(workName(7, "add-login"), "0007-add-login");
  assert.equal(nameOfBranch("work/0007-add-login"), "0007-add-login");
  assert.equal(nameOfBranch("main"), null);
  assert.equal(nameOfBranch("work/add-login"), null);
  assert.equal(nameOfBranch("work/007-add-login"), null);
  // Past 9999 the number takes the digits it needs, and is a work's all the same.
  assert.equal(workName(10_000, "add-login"), "10000-add-login");
  assert.equal(nameOfBranch("work/10000-add-login"), "10000-add-login");
  assert.equal(highestNumber(["9999-old", "10000-add-login", "0003-first", "notes"]), 10_000);
});

test("a slug is lower-case words joined by hyphens", () => {
  checkSlug("add-login-2");
  for (const wrong of ["Add-login", "add_login", "add--login", "-add", "", "a".repeat(51)]) {
    assert.throws(() => checkSlug(wrong), /is no name for a work/, wrong);
  }
});

test("the highest number counts names of works alone", () => {
  assert.equal(highestNumber(["0003-a", "0012-b", "main", "README", "12-x", ""]), 12);
  assert.equal(highestNumber([]), 0);
});

test("a title comes from the slug where none is given", () => {
  assert.equal(titleOfSlug("add-login"), "Add login");
});

test("the template gives a file with its header and every section", () => {
  const work = parseWork(fresh("standard"));
  assert.equal(work.title, "0007 Add login");
  assert.equal(work.header.get("Lane"), "standard");
  assert.equal(work.header.get("Branch"), "work/0007-add-login");
  assert.deepEqual(
    [...work.sections.keys()],
    [
      "Intent",
      "Scope",
      "Acceptance criteria",
      "Plan",
      "Outcome",
      "Outcome/What changed",
      "Outcome/Deviations",
      "Outcome/Left over",
      "Outcome/Review",
      "Outcome/Verification",
    ],
  );
});

test("a file as the template gives it lacks everything that is to be written", () => {
  const problems = workProblems(fresh("standard")).join("\n");
  for (const section of ["Intent", "Scope", "Acceptance criteria", "Plan", "Outcome: What changed"]) {
    assert.match(problems, new RegExp(`"${section}" is not filled in`));
  }
  assert.match(problems, /"Plan" is not approved/);
  // What deviated and what is left over start as "none" and "nothing": they are written where there is something to say.
  assert.doesNotMatch(problems, /Verification|Deviations|Left over/);
});

test("the quick lane's file lacks only its intent and what changed, whatever else it holds", () => {
  assert.deepEqual(workProblems(fresh("quick")), [
    '"Intent" is not filled in',
    '"Outcome: What changed" is not filled in',
  ]);
  const cut = ["Scope", "Acceptance criteria", "Plan"].reduce(
    (text, section) => removeSection(text, `## ${section}`),
    fresh("quick"),
  );
  assert.deepEqual([...parseWork(cut).sections.keys()].slice(0, 2), ["Intent", "Outcome"]);
  assert.equal(removeSection(cut, "## Scope"), cut);
});

test("criteria that are not numbered are no criteria", () => {
  const bullets = complete("standard").replace(
    "1. A person with an account logs in.",
    "- A person with an account logs in.",
  );
  assert.deepEqual(workProblems(bullets), ['"Acceptance criteria" holds no numbered criterion']);
});

test("a complete file lacks nothing, in each lane", () => {
  for (const lane of ["quick", "standard", "planned"]) assert.deepEqual(workProblems(complete(lane)), [], lane);
});

test("a plan that nobody approved is missing, but for the quick lane", () => {
  const unapproved = complete("standard").replace(/^Approved: .*$/m, "Approved:");
  assert.match(workProblems(unapproved).join("\n"), /"Plan" is not approved/);
  assert.match(workProblems(complete("planned").replace(/^Approved: .*\n/m, "")).join("\n"), /"Plan" is not approved/);
  assert.deepEqual(workProblems(complete("quick").replace(/^Approved: .*$/m, "Approved:")), []);
});

test("what a review reads the change against is what the person asked and approved, and not the outcome", () => {
  assert.deepEqual(askedProblems(fresh("standard")), [
    '"Intent" is not filled in',
    '"Scope" is not filled in',
    '"Acceptance criteria" is not filled in',
    '"Plan" is not filled in',
    '"Plan" is not approved: once the person has said yes, write what they decided, with its day, after "Approved:"',
  ]);
  // The outcome is written after the review, and the quick lane has no review.
  const before = complete("planned").replace(/^People log in\.$/m, "<what is true now>");
  assert.notDeepEqual(workProblems(before), []);
  assert.deepEqual(askedProblems(before), []);
  assert.deepEqual(askedProblems(complete("standard").replace(/^Approved: .*$/m, "Approved:")), [
    '"Plan" is not approved: once the person has said yes, write what they decided, with its day, after "Approved:"',
  ]);
});

test("an approval alone is no plan", () => {
  const noPlan = complete("standard").replace("Add the form, then the session.\n", "");
  assert.deepEqual(workProblems(noPlan), ['"Plan" is not filled in']);
});

test("a lane that does not exist is named", () => {
  assert.match(workProblems(complete("fast")).join("\n"), /"Lane" must be quick, standard, planned: it is "fast"/);
});

test("one placeholder left in a section leaves it not filled in, and text with angle brackets does not", () => {
  const half = complete("standard").replace("- the login form", "- the login form\n- <what the work changes>");
  assert.deepEqual(workProblems(half), ['"Scope" is not filled in']);
  const markup = complete("standard").replace("People log in.", "The `<form>` posts to /login.\n<LoginForm /> is new.");
  assert.deepEqual(workProblems(markup), []);
});

test("a line that is nothing but a link in angle brackets is written, and a placeholder that names a kind is not", () => {
  const linked = complete("standard").replace(
    "- the login form",
    "- the login form\n- <https://example.com/login?next=1>\n\n<mailto:someone@example.com>",
  );
  assert.deepEqual(workProblems(linked), []);
  // The template's own line for the plan opens as a link does, with a word and a colon.
  const plan = complete("standard").replace("Add the form, then the session.", "<standard: a few lines>");
  assert.deepEqual(workProblems(plan), ['"Plan" is not filled in']);
});

test("a heading inside a code block opens no section", () => {
  const fenced = complete("standard").replace("People log in.", "People log in.\n\n```\n## Not a section\n```");
  assert.ok(!parseWork(fenced).sections.has("Not a section"));
  assert.deepEqual(workProblems(fenced), []);
  // Nor in one that quotes the marks of another.
  for (const [opens, quotes] of [
    ["~~~", "```"],
    ["````", "```"],
  ] as const) {
    const text = complete("standard").replace(
      "People log in.",
      `People log in.\n\n${opens}md\n${quotes}\n## Not a section\n${opens}`,
    );
    assert.ok(!parseWork(text).sections.has("Not a section"), opens);
    assert.deepEqual(workProblems(text), []);
  }
});

test("a heading of the author's inside the plan opens no section, and the approval under it is found", () => {
  const parted = complete("planned").replace(
    "Add the form, then the session.",
    "### Steps\n\nAdd the form.\n\n### Risks\n\nNone.",
  );
  assert.deepEqual(workProblems(parted), []);
  assert.ok(parseWork(parted).sections.get("Plan")?.includes("### Risks"));
  assert.ok(parseWork(parted).sections.has("Outcome/What changed"));
});

test("closing sets the status and the moment, and writes the verification", () => {
  const closed = closeWork(complete("standard"), ["- `pnpm test`: passed"], "2026-12-07T15:44+01:00", null);
  const work = parseWork(closed);
  assert.ok(isClosed(closed));
  assert.equal(work.header.get("Closed"), "2026-12-07T15:44+01:00");
  assert.deepEqual([...work.header.keys()], ["Lane", "Status", "Branch", "Opened", "Closed"]);
  assert.deepEqual(
    work.sections.get("Outcome/Verification")?.filter((line) => line !== ""),
    ["- `pnpm test`: passed"],
  );
  assert.deepEqual(
    work.sections.get("Outcome/Left over")?.filter((line) => line !== ""),
    ["nothing"],
  );
  assert.ok(!isClosed(complete("standard")));
});

test("a file that git checked out with Windows line ends is read, closed and reopened alike", () => {
  const windows = complete("standard").replaceAll("\n", "\r\n");
  assert.deepEqual(workProblems(windows), []);
  const closed = closeWork(windows, ["- `pnpm test`: passed"], "2026-12-07T15:44+01:00", null);
  assert.ok(isClosed(closed));
  assert.ok(!closed.includes("\r"));
  assert.equal(parseWork(closed).header.get("Closed"), "2026-12-07T15:44+01:00");
  const reopened = reopenWork(closed.replaceAll("\n", "\r\n"), "2026-12-08T09:00+01:00");
  assert.ok(!reopened.includes("\r"));
  assert.equal(parseWork(reopened).header.get("Reopened"), "2026-12-08T09:00+01:00");
});

test("a moment is the day and the minute on the machine's clock, with its offset, and reads back as that minute", () => {
  for (const now of [
    new Date(2026, 11, 15, 10, 32, 47),
    new Date(2026, 6, 1, 0, 5),
    new Date(2027, 0, 1, 23, 59, 59),
  ]) {
    const moment = momentOf(now);
    const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const minute = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
    assert.match(moment, new RegExp(`^${day}T${minute}[+-]\\d{2}:\\d{2}$`));
    assert.equal(momentTime(moment), now.getTime() - now.getSeconds() * 1000 - now.getMilliseconds());
  }
  assert.equal(momentTime("2026-12-15T10:32+01:00"), Date.UTC(2026, 11, 15, 9, 32));
  assert.equal(momentTime("2026-12-15T10:32-05:30"), Date.UTC(2026, 11, 15, 16, 2));
  assert.equal(momentTime("2026-12-15T10:32+00:00"), Date.UTC(2026, 11, 15, 10, 32));
});

test("a day, or a moment in another form or that the calendar or the clock has not, reads as none", () => {
  for (const text of [
    "2026-12-15",
    "2026-12-15T10:32",
    "2026-12-15T10:32Z",
    "2026-12-15T10:32:05+01:00",
    "2026-12-15 10:32+01:00",
    " 2026-12-15T10:32+01:00",
    "2026-02-30T10:32+01:00",
    "2026-13-01T10:32+01:00",
    "2026-12-15T24:00+01:00",
    "2026-12-15T10:60+01:00",
    "2026-12-15T10:32+15:00",
    "2026-12-15T10:32+01:60",
  ]) {
    assert.equal(momentTime(text), null, text);
  }
});

/** A work's file opened at a moment, as `honsha work new` writes it. */
const openedAt = (moment: string): string =>
  complete("standard").replace("- Opened: 2026-12-06", `- Opened: ${moment}`);

test("closing writes how long the development took: from the opening to the moment that the commit was ready", () => {
  const closed = closeWork(
    openedAt("2026-12-06T09:00+01:00"),
    ["- `pnpm test`: passed"],
    "2026-12-07T15:44+01:00",
    Date.UTC(2026, 11, 7, 11, 5, 40),
  );
  const work = parseWork(closed);
  // From 08:00 to 11:05:40 of the next day, as the world's clock reads both: nights count, and the minute is rounded.
  assert.equal(work.header.get("Development"), "27h 06m");
  assert.equal(work.header.get("Closed"), "2026-12-07T15:44+01:00");
  assert.deepEqual([...work.header.keys()], ["Lane", "Status", "Branch", "Opened", "Closed", "Development"]);

  const short = closeWork(
    openedAt("2026-12-06T09:00+00:00"),
    [],
    "2026-12-06T10:00+00:00",
    Date.UTC(2026, 11, 6, 9, 7),
  );
  assert.equal(parseWork(short).header.get("Development"), "0h 07m");
});

test("a reopened work counts the stretch from its reopening alone, and keeps the earlier one until it closes again", () => {
  const first = closeWork(
    openedAt("2026-12-06T09:00+00:00"),
    ["- first"],
    "2026-12-06T12:00+00:00",
    Date.UTC(2026, 11, 6, 11, 30),
  );
  const reopened = reopenWork(first, "2026-12-08T09:00-05:00");
  const open = parseWork(reopened).header;
  assert.equal(open.get("Status"), "open");
  assert.equal(open.get("Reopened"), "2026-12-08T09:00-05:00");
  assert.equal(open.get("Development"), "2h 30m");
  assert.ok(!open.has("Closed"));
  assert.ok(!isClosed(reopened));

  // The reopening is at 14:00 of the world's clock, in another zone: the stretch to 14:45 adds 45 minutes.
  const again = closeWork(reopened, ["- second"], "2026-12-08T10:00-05:00", Date.UTC(2026, 11, 8, 14, 45));
  const closed = parseWork(again).header;
  assert.equal(closed.get("Development"), "3h 15m");
  assert.equal(closed.get("Closed"), "2026-12-08T10:00-05:00");
  assert.deepEqual([...closed.keys()], ["Lane", "Status", "Branch", "Opened", "Closed", "Development"]);
});

/** Whether a work's file says nothing of how long the development took. */
const without = (text: string): boolean => !parseWork(text).header.has("Development");

test("a close writes no development where its stretch has no known start or end, or ends before it starts", () => {
  // Opened before the moment was written: a day alone.
  const dayOnly = closeWork(complete("standard"), [], "2026-12-07T10:00+00:00", Date.UTC(2026, 11, 7, 9));
  assert.ok(without(dayOnly));
  // Reopened after a close that wrote none: the earlier stretch is unknown.
  assert.ok(
    without(
      closeWork(reopenWork(dayOnly, "2026-12-08T09:00+00:00"), [], "2026-12-08T11:00+00:00", Date.UTC(2026, 11, 8, 10)),
    ),
  );
  // No moment of the commit's readiness.
  assert.ok(without(closeWork(openedAt("2026-12-06T09:00+00:00"), [], "2026-12-06T10:00+00:00", null)));
  // A clock set back.
  assert.ok(
    without(closeWork(openedAt("2026-12-06T09:00+00:00"), [], "2026-12-06T10:00+00:00", Date.UTC(2026, 11, 6, 8, 59))),
  );
  // A total that the new stretch leaves unknown says nothing of the earlier one either.
  const first = closeWork(openedAt("2026-12-06T09:00+00:00"), [], "2026-12-06T12:00+00:00", Date.UTC(2026, 11, 6, 10));
  assert.equal(parseWork(first).header.get("Development"), "1h 00m");
  assert.ok(without(closeWork(reopenWork(first, "2026-12-08T09:00+00:00"), [], "2026-12-08T11:00+00:00", null)));
});

test("closing and reopening change the lines under the title alone, never the author's below them", () => {
  const authors = "- Closed: a line of the author's\n- Development: another\n- Reopened: and a third";
  const text = openedAt("2026-12-06T09:00+00:00").replace("- the login form", `- the login form\n${authors}`);
  const closed = closeWork(text, [], "2026-12-06T12:00+00:00", Date.UTC(2026, 11, 6, 10));
  assert.ok(closed.includes(authors));
  assert.equal(parseWork(closed).header.get("Closed"), "2026-12-06T12:00+00:00");
  const reopened = reopenWork(closed, "2026-12-07T09:00+00:00");
  assert.ok(reopened.includes(authors));
  assert.equal(parseWork(reopened).header.get("Reopened"), "2026-12-07T09:00+00:00");
  assert.equal(parseWork(reopened).header.get("Development"), "1h 00m");
});

test("a pull request's text is the path of the work's file and its outcome as the file holds it, and nothing else", () => {
  const path = "docs/work/0007-add-login.md";
  const outcome = complete("standard").slice(complete("standard").indexOf("## Outcome"));
  assert.equal(
    pullRequestText(`${complete("standard")}\n## Later\n\nNot the outcome.\n`, path),
    `The work's file, with what was asked and the plan: \`${path}\`.\n\n${outcome}`,
  );
  assert.equal(
    pullRequestText(complete("standard").replaceAll("\n", "\r\n"), path),
    pullRequestText(complete("standard"), path),
  );
  // The section is read outside fenced blocks, as the file's headings are: a heading inside one ends nothing.
  const fenced = complete("standard").replace("People log in.", "People log in.\n\n```\n## Not a section\n```");
  assert.match(pullRequestText(fenced, path), /People log in\.\n\n```\n## Not a section\n```\n\n### Deviations/);
});

test("a section is replaced up to the next heading, and added where it is missing", () => {
  const text = "# T\n\n## A\n\nold\n\n## B\n\nkept\n";
  assert.equal(replaceSection(text, "## A", ["new"]), "# T\n\n## A\n\nnew\n\n## B\n\nkept\n");
  assert.equal(replaceSection(text, "## C", ["added"]), "# T\n\n## A\n\nold\n\n## B\n\nkept\n\n## C\n\nadded\n");
});

test("what writes in a work's file finds a heading as the file is read: outside a fence, and a part under the outcome alone", () => {
  // A plan whose last part is named as a part of the outcome, after a fenced block that quotes that line.
  const plan = "Add the form.\n\n```\n### Verification\n\nquoted\n```\n\n### Verification\n\nTry the form by hand.";
  const own = complete("standard").replace("Add the form, then the session.", plan);
  const closed = closeWork(own, ["- `pnpm test`: passed"], "2026-12-07T15:44+01:00", null);
  assert.ok(closed.includes(`${plan}\n\nApproved: "ok, go" (2026-12-06)\n\n## Outcome`));
  assert.match(closed, /### Verification\n\n- `pnpm test`: passed\n$/);
  assert.equal(closed.match(/passed/g)?.length, 1);
  assert.equal(replaceSection(own, "### Review", ["Passed."]).includes(plan), true);

  // A fence that quotes the outcome's headings is no outcome: the lane's line goes under the true one.
  const quoted = "```\n## Outcome\n\n### Deviations\n\nnone\n```";
  const raised = raiseLane(
    complete("standard").replace("Add the form, then the session.", quoted),
    "planned",
    template,
  );
  assert.ok(raised.includes(`${quoted}\n\nApproved:`));
  assert.ok(raised.includes("### Deviations\n\n<why the work took the planned lane>\n\n### Left over"));

  // A section that a fence quotes is not there: a quick work that is raised gets the sections that it lacks.
  const quick = complete("quick").replace("People log in.", "People log in.\n\n```\n## Scope\n```");
  const withScope = raiseLane(removeSection(removeSection(quick, "## Scope"), "## Plan"), "standard", template);
  assert.match(withScope, /^## Scope\n\nIn:\n\n- <what the work changes>/m);
  assert.ok(withScope.includes("People log in.\n\n```\n## Scope\n```"));
});

test("a plan is approved once what the person decided is after its mark, and never in the quick lane", () => {
  assert.ok(isApproved(complete("standard")));
  assert.ok(!isApproved(fresh("standard")));
  assert.ok(!isApproved(complete("quick")));
});

test("what a work asks is compared by section: the lines that went and those that came, and nothing of its outcome", () => {
  const approved = complete("standard");
  assert.deepEqual(askedChanges(approved, approved), []);
  assert.deepEqual(askedChanges(approved, approved.replace("It is done.", "It is done, and more.")), []);
  const asksLess = approved
    .replace("1. A person with an account logs in.", "1. The form is there.")
    .replace("- the login form", "- the login form\n- a limit that the person takes");
  assert.deepEqual(askedChanges(approved, asksLess), [
    "Scope:",
    "  + - a limit that the person takes",
    "Acceptance criteria:",
    "  - 1. A person with an account logs in.",
    "  + 1. The form is there.",
  ]);
});

test("a raised lane asks under Deviations why, in the place of none or after what is written, and once", () => {
  const why = "<why the work took the planned lane>";
  const raised = raiseLane(complete("standard"), "planned", template);
  assert.match(raised, /^- Lane: planned$/m);
  assert.ok(raised.includes(`### Deviations\n\n${why}\n\n### Left over`));
  assert.deepEqual(workProblems(raised), ['"Outcome: Deviations" is not filled in']);
  assert.deepEqual(workProblems(raised.replace(why, "A new dependency came in.")), []);

  // What is written there already stays, and the line comes after it.
  const told = complete("quick").replace(
    "### Deviations\n\nnone",
    "### Deviations\n\nThe form moved.\nSo did its test.",
  );
  const standard = raiseLane(told, "standard", template);
  assert.ok(
    standard.includes(
      "### Deviations\n\nThe form moved.\nSo did its test.\n\n<why the work took the standard lane>\n\n### Left over",
    ),
  );
  // A line that still waits for an earlier lane gives its place to the new one.
  const twice = raiseLane(standard, "planned", template);
  assert.ok(twice.includes(`So did its test.\n\n${why}\n\n### Left over`));
  assert.doesNotMatch(twice, /standard lane>/);

  // A heading of the author's own, above the outcome, is no part of it.
  const own = complete("standard").replace("Add the form, then the session.", "### Deviations\n\nAdd the form.");
  assert.ok(raiseLane(own, "planned", template).includes("### Deviations\n\nAdd the form.\n\nApproved:"));
});
