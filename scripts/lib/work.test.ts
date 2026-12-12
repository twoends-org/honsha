import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { PLUGIN_ROOT } from "./paths.ts";
import {
  askedChanges,
  askedProblems,
  checkSlug,
  closeWork,
  highestNumber,
  isApproved,
  isClosed,
  nameOfBranch,
  parseWork,
  pullRequestText,
  removeSection,
  renderWork,
  replaceSection,
  titleOfSlug,
  workName,
  workProblems,
} from "./work.ts";

const template = readFileSync(join(PLUGIN_ROOT, "templates", "work.md"), "utf8");

function fresh(lane: string): string {
  return renderWork(template, {
    number: "0007",
    title: "Add login",
    lane,
    branch: "work/0007-add-login",
    date: "2026-12-06",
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
    '"Plan" is not approved: once the person has said yes, write their words after "Approved:"',
  ]);
  // The outcome is written after the review, and the quick lane has no review.
  const before = complete("planned").replace(/^People log in\.$/m, "<what is true now>");
  assert.notDeepEqual(workProblems(before), []);
  assert.deepEqual(askedProblems(before), []);
  assert.deepEqual(askedProblems(complete("standard").replace(/^Approved: .*$/m, "Approved:")), [
    '"Plan" is not approved: once the person has said yes, write their words after "Approved:"',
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

test("closing sets the status and the day, and writes the verification", () => {
  const closed = closeWork(complete("standard"), ["- `pnpm test`: passed"], "2026-12-07");
  const work = parseWork(closed);
  assert.ok(isClosed(closed));
  assert.equal(work.header.get("Closed"), "2026-12-07");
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

test("a file that git checked out with Windows line ends is read and closed alike", () => {
  const windows = complete("standard").replaceAll("\n", "\r\n");
  assert.deepEqual(workProblems(windows), []);
  const closed = closeWork(windows, ["- `pnpm test`: passed"], "2026-12-07");
  assert.ok(isClosed(closed));
  assert.ok(!closed.includes("\r"));
  assert.equal(parseWork(closed).header.get("Closed"), "2026-12-07");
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

test("a plan is approved once the person's words are after its mark, and never in the quick lane", () => {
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
