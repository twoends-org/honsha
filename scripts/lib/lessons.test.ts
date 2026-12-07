import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addLesson,
  checkTopic,
  FIELD_LIMIT,
  lessonsLine,
  parseFields,
  parseTopic,
  shownLesson,
  TOPIC_CAP,
  wordsHeld,
  type Lesson,
} from "./lessons.ts";

const FIELDS =
  "Symptom: The build passes here and fails in CI.\nCause: The lockfile was not committed.\nDo: Commit the lockfile with the manifest.\n";

const lesson = (number: number): Lesson => ({
  heading: "2026-12-06, 0007-add-login",
  symptom: `Symptom ${number}`,
  cause: "A cause.",
  do: "A thing to do.",
});

test("a topic is lower-case words joined by hyphens", () => {
  checkTopic("windows-shell");
  for (const wrong of ["Build", "build tools", "build_tools", "", "-build", "a".repeat(31)]) {
    assert.throws(() => checkTopic(wrong), /is no name for a topic/, wrong);
  }
});

test("a lesson is read from three labelled lines, in any order and with Windows line ends", () => {
  assert.deepEqual(parseFields(FIELDS), {
    symptom: "The build passes here and fails in CI.",
    cause: "The lockfile was not committed.",
    do: "Commit the lockfile with the manifest.",
  });
  const shuffled = "- do: Commit it.\r\n\r\n- cause: It was not committed.\r\n- symptom: CI fails.\r\n";
  assert.deepEqual(parseFields(shuffled), { symptom: "CI fails.", cause: "It was not committed.", do: "Commit it." });
});

test("a lesson that lacks a field, repeats one, runs on or says more is refused, with every problem at once", () => {
  const wrong = `Symptom: one\nSymptom: two\nCause: ${"x".repeat(FIELD_LIMIT + 1)}\nAnd then I tried something else.\n`;
  assert.throws(
    () => parseFields(wrong),
    (error: Error) => {
      assert.match(error.message, /`Symptom:` is given twice/);
      assert.match(error.message, /`Cause:` is 301 characters long, and 300 is the most/);
      assert.match(error.message, /a line that opens with none of .*"And then I tried something else\."/);
      assert.match(error.message, /`Do:` is missing/);
      return true;
    },
  );
  assert.throws(() => parseFields("Symptom:\nCause: a\nDo: b\n"), /`Symptom:` is missing/);
});

test("the first lesson of a topic makes its file, and the next ones follow it", () => {
  const first = addLesson(null, "build", lesson(1));
  assert.equal(
    first,
    "# Lessons: build\n\n## 2026-12-06, 0007-add-login\n\n- Symptom: Symptom 1\n- Cause: A cause.\n- Do: A thing to do.\n",
  );
  const second = addLesson(first.replaceAll("\n", "\r\n"), "build", { ...lesson(2), heading: "2026-12-07" });
  assert.ok(!second.includes("\r"));
  assert.deepEqual(parseTopic(second), [lesson(1), { ...lesson(2), heading: "2026-12-07" }]);
});

test("a full topic takes no more, and says how room is made", () => {
  let text: string | null = null;
  for (let number = 1; number <= TOPIC_CAP; number += 1) text = addLesson(text, "build", lesson(number));
  assert.throws(
    () => addLesson(text, "build", lesson(TOPIC_CAP + 1)),
    /holds 10 lessons, and 10 is the most: rewrite its file first/,
  );
});

test("a symptom that the topic holds already is not written twice", () => {
  const text = addLesson(null, "build", lesson(1));
  assert.throws(
    () => addLesson(text, "build", { ...lesson(1), symptom: "symptom  1." }),
    /holds this symptom already, under "2026-12-06, 0007-add-login"/,
  );
});

test("a file that a person rewrote by hand is still read", () => {
  const text =
    "# Lessons: build\n\nSome words of the person.\n\n## Lockfiles\n\n- Symptom: CI fails.\n- Do: Commit the lockfile.\n\n## Empty\n";
  assert.deepEqual(parseTopic(text), [
    { heading: "Lockfiles", symptom: "CI fails.", cause: "", do: "Commit the lockfile." },
    { heading: "Empty", symptom: "", cause: "", do: "" },
  ]);
});

test("a lesson is found by the words that it holds, in its topic or its text, whatever the case", () => {
  const one = { heading: "2026-12-06", symptom: "CI fails.", cause: "The lockfile was missing.", do: "Commit it." };
  assert.equal(wordsHeld("build", one, ["LOCKFILE", "build"]), 2);
  assert.equal(wordsHeld("build", one, ["lockfile", "deploy"]), 1);
  assert.equal(wordsHeld("build", one, ["deploy"]), 0);
  assert.deepEqual(shownLesson("build", "machine", one), [
    "build (machine), 2026-12-06",
    "  Symptom: CI fails.",
    "  Cause: The lockfile was missing.",
    "  Do: Commit it.",
  ]);
});

test("the start context says that there are lessons, and weighs the same whatever store and however many topics hold them", () => {
  const none = { project: [], machine: [], hub: [] };
  assert.deepEqual(lessonsLine(none), []);
  const line = [
    "- Earlier work left lessons: `honsha lesson find` names their topics, and with words it searches them.",
  ];
  assert.deepEqual(lessonsLine({ ...none, machine: ["git"] }), line);
  assert.deepEqual(lessonsLine({ ...none, project: ["build"] }), line);
  assert.deepEqual(lessonsLine({ ...none, hub: ["store"] }), line);
  const many = Array.from({ length: 11 }, (_, index) => `topic-${index + 1}`);
  assert.deepEqual(lessonsLine({ project: many, machine: ["git"], hub: ["store"] }), line);
});
