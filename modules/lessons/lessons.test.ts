import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addLesson,
  checkTopic,
  FIELD_LIMIT,
  type Lesson,
  mendTopic,
  parseFields,
  parseTopic,
  sameSymptom,
  shownLesson,
  TOPIC_CAP,
  topicProblems,
  wordsHeld,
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
    /holds 10 lessons, and 10 is the most: keep the three lines of this one meanwhile\. Show the person the topic and which two lessons would become one, or which no longer holds, and rewrite its file on their yes; then add this one$/,
  );
});

test("a symptom that the topic holds already is not written twice", () => {
  const text = addLesson(null, "build", lesson(1));
  assert.throws(
    () => addLesson(text, "build", { ...lesson(1), symptom: "symptom  1." }),
    /holds this symptom already, under "2026-12-06, 0007-add-login"/,
  );
});

test("two symptoms are one whatever their case and their marks, in any script, and none is one with nothing", () => {
  assert.ok(sameSymptom("CI fails.", "ci  fails"));
  assert.ok(sameSymptom("Il test è lento", "il test È lento!"));
  assert.ok(!sameSymptom("Il test è lento", "Il test e lento"));
  assert.ok(!sameSymptom("ビルドが失敗する", "テストが遅い"));
  assert.ok(sameSymptom("ビルドが失敗する。", "ビルドが失敗する"));
  assert.ok(!sameSymptom("", ""));
  assert.ok(!sameSymptom("...", ""));
});

test("a file that a person rewrote by hand is still read", () => {
  const text =
    "# Lessons: build\n\nSome words of the person.\n\n## Lockfiles\n\n- Symptom: CI fails.\n- Do: Commit the lockfile.\n\n## Empty\n";
  assert.deepEqual(parseTopic(text), [
    { heading: "Lockfiles", symptom: "CI fails.", cause: "", do: "Commit the lockfile." },
    { heading: "Empty", symptom: "", cause: "", do: "" },
  ]);
});

test("a topic's file that a hand wrote is told what is wrong with it, by what its readers would miss", () => {
  const written = addLesson(addLesson(null, "build", lesson(1)), "build", lesson(2));
  assert.deepEqual(topicProblems(written), []);
  // What a person says under the title, before the first lesson, is theirs to say.
  assert.deepEqual(topicProblems(written.replace("\n\n## ", "\n\nSome words of the person.\n\n## ")), []);
  assert.deepEqual(topicProblems(written.replaceAll("\n", "\r\n")), []);

  assert.deepEqual(topicProblems("# Lessons: build\n\nNothing yet.\n"), [
    "it holds no lesson: a lesson is a `## ` heading and three lines, `- Symptom: `, `- Cause: ` and `- Do: `",
  ]);

  const wrong = [
    "# Lessons: build",
    "",
    "## First",
    "",
    "- Symptom: CI fails.",
    "  It fails on the second run too.",
    "- Cause: The lockfile was missing.",
    "Do: Commit it.",
    "",
    "## Second",
    "",
    "- Symptom: ci  fails",
    `- Cause: ${"x".repeat(FIELD_LIMIT + 1)}`,
    "- Do: Commit it.",
    "",
  ].join("\n");
  // A lesson is named by its place too: two of one day, or of one work, have one heading.
  assert.deepEqual(topicProblems(wrong), [
    'lesson 1, "First", lacks `Do`',
    'lesson 1, "First", holds 2 lines that are no field of it, and its readers are not shown them: "It fails on the second run too."',
    'in lesson 2, "Second", `Cause` is 301 characters long, and its readers are shown the first 300',
    'lesson 2, "Second", holds the symptom of lesson 1, "First"',
  ]);
  // Two lessons that lack their symptom are not one lesson twice.
  assert.deepEqual(topicProblems("# Lessons: build\n\n## 2026-12-01\n\n- Do: a\n---\n\n## 2026-12-01\n\n- Do: b\n"), [
    'lesson 1, "2026-12-01", lacks `Symptom`, `Cause`',
    'lesson 1, "2026-12-01", holds 1 line that is no field of it, and its readers are not shown it: "---"',
    'lesson 2, "2026-12-01", lacks `Symptom`, `Cause`',
  ]);

  let full: string | null = null;
  for (let number = 1; number <= TOPIC_CAP; number += 1) full = addLesson(full, "build", lesson(number));
  const over = `${full ?? ""}\n## One more\n\n- Symptom: Another.\n- Cause: A cause.\n- Do: A thing to do.\n`;
  assert.deepEqual(topicProblems(over), ["it holds 11 lessons, and 10 is the most"]);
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

/** A topic's file of these lessons, one after the other, as `honsha lesson add` writes it. */
const topicOf = (...numbers: number[]): string =>
  numbers.reduce<string | null>((text, number) => addLesson(text, "build", lesson(number)), null) ?? "";

const symptoms = (text: string): string[] => parseTopic(text).map((each) => each.symptom);

test("two sides that each added lessons to one topic are mended: the lessons brought in, then the work's own", () => {
  const mended = mendTopic(topicOf(1), topicOf(1, 2, 3), topicOf(1, 4));
  assert.deepEqual(mended, { text: topicOf(1, 4, 2, 3), unresolved: null });
  // Whatever line ends a side has, and a topic that both sides made anew where they open alike.
  assert.deepEqual(mendTopic(null, topicOf(2).replaceAll("\n", "\r\n"), topicOf(4)), {
    text: topicOf(4, 2),
    unresolved: null,
  });
  // A lesson that both sides added is held once.
  assert.deepEqual(symptoms(mendTopic(topicOf(1), topicOf(1, 2, 3), topicOf(1, 2, 4))?.text ?? ""), [
    "Symptom 1",
    "Symptom 2",
    "Symptom 4",
    "Symptom 3",
  ]);
});

/** A topic's file with a note of its author's under the title. */
const noted = (text: string, note: string): string =>
  text.replace("# Lessons: build\n", `# Lessons: build\n\n${note}\n`);

test("what stands before the first lesson is mended where one side alone changed it, and not where both did", () => {
  const mine = mendTopic(topicOf(1), noted(topicOf(1, 2), "Mine."), topicOf(1, 3));
  assert.deepEqual(mine, { text: noted(topicOf(1, 3, 2), "Mine."), unresolved: null });
  const theirs = mendTopic(topicOf(1), topicOf(1, 2), noted(topicOf(1, 3), "Theirs."));
  assert.deepEqual(theirs, { text: noted(topicOf(1, 3, 2), "Theirs."), unresolved: null });
  assert.equal(mendTopic(topicOf(1), noted(topicOf(1, 2), "Mine."), noted(topicOf(1, 3), "Theirs.")), null);
  // A topic made anew on both sides, with another title on each.
  assert.equal(mendTopic(null, topicOf(2), topicOf(3).replace("build", "builds")), null);
});

test("a lesson that a side changed or took out is not mended", () => {
  const changed = topicOf(1, 2).replace("- Cause: A cause.", "- Cause: Another cause.");
  assert.equal(mendTopic(topicOf(1, 2), `${changed}\n## 2026-12-07\n\n- Symptom: More\n`, topicOf(1, 2, 3)), null);
  assert.equal(mendTopic(topicOf(1, 2), topicOf(1, 2, 3), changed), null);
  assert.equal(mendTopic(topicOf(1, 2), topicOf(1, 2, 3), topicOf(1)), null);
  assert.equal(mendTopic(topicOf(1, 2), topicOf(2, 3), topicOf(1, 2, 4)), null);
});

test("a mended topic over the limit, or with one symptom twice, holds the lessons of both and stays a conflict", () => {
  const eight = [1, 2, 3, 4, 5, 6, 7, 8];
  const over = mendTopic(topicOf(...eight), topicOf(...eight, 9, 10), topicOf(...eight, 11));
  assert.deepEqual(
    symptoms(over?.text ?? ""),
    [...eight, 11, 9, 10].map((number) => `Symptom ${number}`),
  );
  assert.match(
    over?.unresolved ?? "",
    /it would hold 11 lessons, and 10 is the most: show the person the topic and which two lessons would become one, or which no longer holds, and rewrite it on their yes$/,
  );

  const same = addLesson(topicOf(1), "build", { ...lesson(2), heading: "2026-12-07", cause: "Another cause." });
  const twice = mendTopic(topicOf(1), topicOf(1, 2), same);
  assert.deepEqual(symptoms(twice?.text ?? ""), ["Symptom 1", "Symptom 2", "Symptom 2"]);
  assert.match(twice?.unresolved ?? "", /two lessons hold the symptom "Symptom 2": make them one/);
});

test("a file of many lessons is judged in no more time than it takes to read it", () => {
  const lessons = Array.from({ length: 20_000 }, (_, at) => `## A day\n\n- Symptom: S${at}\n- Cause: C\n- Do: D\n`);
  const last = "## A day\n\n- Symptom: s7.\n- Cause: C\n- Do: D\n";
  const start = performance.now();
  const problems = topicProblems(`# Lessons: many\n\n${[...lessons, last].join("\n")}`);
  assert.ok(performance.now() - start < 2000);
  assert.deepEqual(problems, [
    "it holds 20001 lessons, and 10 is the most",
    'lesson 20001, "A day", holds the symptom of lesson 8, "A day"',
  ]);
});
