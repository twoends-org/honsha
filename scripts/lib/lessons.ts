// A lesson is what a piece of work paid to learn, written so that the next one does not pay again: what was seen, why
// it happened, what to do. Lessons are kept by topic, one file for each, in three stores: the project's, committed
// with the work that learnt it; the machine's, for what is true of the tools here and of no project; and the hub's,
// for what holds for more projects than one. The machine's are in the plugin's folder of the person's home; the hub's
// are in the hub that the machine names, and a machine that names none has none. This file holds the parts that work
// on text alone.

/** Where a project keeps its lessons, from its root. */
export const LESSONS_FOLDER = "docs/lessons";

/** Where a hub keeps its lessons, from its folder: files of its repository, one for each topic. */
export const HUB_LESSONS = "lessons";

/** Where the machine's lessons are, in the plugin's folder of the person's home. */
export const MACHINE_LESSONS = "lessons";

/** The most lessons that a topic holds. A full topic is rewritten before it grows: two lessons become one, or one goes. */
export const TOPIC_CAP = 10;

/** The most characters of one field. A lesson that needs more is two lessons, or a document of the project. */
export const FIELD_LIMIT = 300;

export const STORES = ["project", "machine", "hub"] as const;
export type Store = (typeof STORES)[number];

export function isStore(value: string): value is Store {
  return (STORES as readonly string[]).includes(value);
}

const FIELDS = ["Symptom", "Cause", "Do"] as const;
type Field = (typeof FIELDS)[number];

export interface Lesson {
  /** When it was learnt and, in a project, by which work: `2026-12-06, 0007-add-login`. */
  heading: string;
  symptom: string;
  cause: string;
  do: string;
}

const TOPIC = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const TOPIC_LIMIT = 30;

/** Whether a name is a topic's: a file of a store under another name, a hub's own notes for instance, is no topic. */
export function isTopic(name: string): boolean {
  return TOPIC.test(name) && name.length <= TOPIC_LIMIT;
}

export function checkTopic(topic: string): void {
  if (!isTopic(topic)) {
    throw new Error(
      `"${topic}" is no name for a topic: use lower-case letters, digits and hyphens, ${TOPIC_LIMIT} characters at most`,
    );
  }
}

/** Reads the three fields of a lesson as its author gives them: one line each, `Symptom:`, `Cause:` and `Do:`. */
export function parseFields(text: string): Omit<Lesson, "heading"> {
  const found = new Map<Field, string>();
  const problems: string[] = [];
  for (const line of text
    .split(/\r?\n/)
    .map((each) => each.trim())
    .filter((each) => each !== "")) {
    const [, label = "", value = ""] = /^(?:[-*]\s*)?(Symptom|Cause|Do):\s*(.*)$/i.exec(line) ?? [];
    const field = FIELDS.find((each) => each.toLowerCase() === label.toLowerCase());
    if (field === undefined) {
      problems.push(
        `a line that opens with none of ${FIELDS.map((each) => `\`${each}:\``).join(", ")}: "${line.slice(0, 60)}"`,
      );
    } else if (found.has(field)) {
      problems.push(`\`${field}:\` is given twice`);
    } else {
      found.set(field, value.trim());
    }
  }
  for (const field of FIELDS) {
    const value = found.get(field);
    if (value === undefined || value === "") problems.push(`\`${field}:\` is missing`);
    else if (value.length > FIELD_LIMIT)
      problems.push(`\`${field}:\` is ${value.length} characters long, and ${FIELD_LIMIT} is the most`);
  }
  if (problems.length > 0) {
    throw new Error(
      `a lesson is three lines, ${FIELDS.map((each) => `\`${each}:\``).join(", ")}, each on one line:\n${problems.map((problem) => `- ${problem}`).join("\n")}`,
    );
  }
  return { symptom: found.get("Symptom") ?? "", cause: found.get("Cause") ?? "", do: found.get("Do") ?? "" };
}

/** The two lines of a topic's file that its readers are shown: a lesson's heading, and a field of it. */
const HEADING_LINE = /^## (.+)$/;
const FIELD_LINE = /^- (Symptom|Cause|Do): (.*)$/;

/** The lessons of a topic's file. A lesson is a `## ` heading and what follows it; a field that is not there is empty. */
export function parseTopic(text: string): Lesson[] {
  const lessons: Lesson[] = [];
  for (const line of text.split(/\r?\n/)) {
    const heading = HEADING_LINE.exec(line)?.[1];
    if (heading !== undefined) {
      lessons.push({ heading: heading.trim(), symptom: "", cause: "", do: "" });
      continue;
    }
    const last = lessons.at(-1);
    const [, field, value = ""] = FIELD_LINE.exec(line) ?? [];
    if (last === undefined || field === undefined) continue;
    if (field === "Symptom") last.symptom = value.trim();
    else if (field === "Cause") last.cause = value.trim();
    else last.do = value.trim();
  }
  return lessons;
}

function renderLesson(lesson: Lesson): string[] {
  return [`## ${lesson.heading}`, "", `- Symptom: ${lesson.symptom}`, `- Cause: ${lesson.cause}`, `- Do: ${lesson.do}`];
}

/** A symptom by its letters and digits alone, of any script. */
const bare = (symptom: string): string =>
  symptom
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/** Whether two symptoms are one, whatever their case, their spaces and their marks. One that says nothing is none. */
export const sameSymptom = (one: string, other: string): boolean => bare(one) !== "" && bare(one) === bare(other);

/**
 * What is wrong with a topic's file, by what its readers would miss: the commands write a file that has none of
 * this, and a hand may write one that does. What stands under the title, before the first lesson, is its author's.
 */
export function topicProblems(text: string): string[] {
  const lessons = parseTopic(text);
  if (lessons.length === 0) {
    return ["it holds no lesson: a lesson is a `## ` heading and three lines, `- Symptom: `, `- Cause: ` and `- Do: `"];
  }
  // The lines of each lesson that are no field of it, in the order of the lessons.
  const stray: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (HEADING_LINE.test(line)) stray.push([]);
    else if (line.trim() !== "" && !FIELD_LINE.test(line)) stray.at(-1)?.push(line.trim());
  }
  const problems =
    lessons.length > TOPIC_CAP ? [`it holds ${lessons.length} lessons, and ${TOPIC_CAP} is the most`] : [];
  // A lesson is named by its place too: two of one day, or of one work, have one heading.
  const named = (index: number): string => `lesson ${index + 1}, "${lessons[index]?.heading ?? ""}",`;
  lessons.forEach((lesson, index) => {
    const name = named(index);
    const held: Record<Field, string> = { Symptom: lesson.symptom, Cause: lesson.cause, Do: lesson.do };
    const lacking = FIELDS.filter((field) => held[field] === "");
    if (lacking.length > 0) problems.push(`${name} lacks ${lacking.map((field) => `\`${field}\``).join(", ")}`);
    const lines = stray[index] ?? [];
    if (lines.length > 0) {
      const count =
        lines.length === 1
          ? "1 line that is no field of it, and its readers are not shown it"
          : `${lines.length} lines that are no field of it, and its readers are not shown them`;
      problems.push(`${name} holds ${count}: "${(lines[0] ?? "").slice(0, 60)}"`);
    }
    for (const field of FIELDS.filter((each) => held[each].length > FIELD_LIMIT)) {
      problems.push(
        `in ${name} \`${field}\` is ${held[field].length} characters long, and its readers are shown the first ${FIELD_LIMIT}`,
      );
    }
    const same = lessons.findIndex((earlier) => sameSymptom(earlier.symptom, lesson.symptom));
    if (same !== -1 && same < index) problems.push(`${name} holds the symptom of ${named(same).slice(0, -1)}`);
  });
  return problems;
}

/** The text of a topic's file with one more lesson at its end. `text` is null where the topic has no file yet. */
export function addLesson(text: string | null, topic: string, lesson: Lesson): string {
  const before = text === null ? [] : parseTopic(text);
  if (before.length >= TOPIC_CAP) {
    throw new Error(
      `the topic "${topic}" holds ${before.length} lessons, and ${TOPIC_CAP} is the most: rewrite its file first, so that two ` +
        "lessons become one or one that no longer holds goes, then add this one",
    );
  }
  const same = before.find((each) => sameSymptom(each.symptom, lesson.symptom));
  if (same !== undefined)
    throw new Error(
      `the topic "${topic}" holds this symptom already, under "${same.heading}": correct that lesson in its file instead`,
    );
  const head = text === null ? `# Lessons: ${topic}` : text.replaceAll("\r\n", "\n").trimEnd();
  return `${[head, "", ...renderLesson(lesson)].join("\n")}\n`;
}

/** A topic's file in parts: what stands before its first lesson, and each lesson as its text, from its heading. */
function partsOf(text: string): { head: string; lessons: string[] } {
  const head: string[] = [];
  const lessons: string[][] = [];
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    if (HEADING_LINE.test(line)) lessons.push([line]);
    else (lessons.at(-1) ?? head).push(line);
  }
  return { head: head.join("\n").trimEnd(), lessons: lessons.map((lines) => lines.join("\n").trimEnd()) };
}

/** The symptoms of lessons, each given as its text. */
const symptomsOf = (lessons: string[]): string[] =>
  lessons.flatMap((lesson) => parseTopic(lesson).map((each) => each.symptom));

export interface MendedTopic {
  /** The topic's file with the lessons of both sides. */
  text: string;
  /** Why the file stays a conflict for the session to resolve, or null where it is mended. */
  unresolved: string | null;
}

/**
 * A topic's file mended after a merge, from its three versions: the one that both sides had (null where both made
 * the file), the work's (`ours`) and the one brought in (`theirs`). It mends only where both sides added lessons to
 * the ones that they had, and left them as they were: what stands before the first lesson may have changed on one
 * side alone. The lessons brought in come first, then the work's own that they do not hold. Gives null where it
 * cannot be mended, as where a side changed or took out a lesson: that is the session's to judge. A topic that the
 * mending would take over the limit, or where two lessons would hold one symptom, has its text and stays a conflict.
 */
export function mendTopic(base: string | null, ours: string, theirs: string): MendedTopic | null {
  const common = base === null ? null : partsOf(base);
  const mine = partsOf(ours);
  const brought = partsOf(theirs);
  let head: string;
  if (mine.head === brought.head || common?.head === mine.head) head = brought.head;
  else if (common?.head === brought.head) head = mine.head;
  else return null;
  const had = common?.lessons ?? [];
  const keeps = (side: string[]): boolean => had.every((lesson, index) => side[index] === lesson);
  if (!keeps(mine.lessons) || !keeps(brought.lessons)) return null;
  const added = mine.lessons.slice(had.length).filter((lesson) => !brought.lessons.includes(lesson));
  const lessons = [...brought.lessons, ...added];
  const text = `${[head, ...lessons].filter((part) => part !== "").join("\n\n")}\n`;

  const reasons: string[] = [];
  if (lessons.length > TOPIC_CAP) {
    reasons.push(
      `it would hold ${lessons.length} lessons, and ${TOPIC_CAP} is the most: make two of them one, or take out one that no longer holds`,
    );
  }
  const theirsAdded = symptomsOf(brought.lessons.slice(had.length));
  for (const symptom of symptomsOf(added)) {
    if (theirsAdded.some((other) => sameSymptom(other, symptom)))
      reasons.push(`two lessons hold the symptom "${cut(symptom)}": make them one`);
  }
  return { text, unresolved: reasons.length === 0 ? null : reasons.join("; ") };
}

/** How many of these words a lesson holds, in its topic or in its text, whatever their case. */
export function wordsHeld(topic: string, lesson: Lesson, words: string[]): number {
  const text = [topic, lesson.symptom, lesson.cause, lesson.do].join("\n").toLowerCase();
  return words.filter((word) => text.includes(word.toLowerCase())).length;
}

/** A field as its reader is shown it: a file that a hand wrote may hold one longer than a lesson's. */
export const cut = (field: string): string => (field.length > FIELD_LIMIT ? `${field.slice(0, FIELD_LIMIT)}…` : field);

/** A lesson as `honsha lesson find` prints it. */
export function shownLesson(topic: string, store: Store, lesson: Lesson): string[] {
  return [
    `${topic} (${store}), ${lesson.heading}`,
    `  Symptom: ${cut(lesson.symptom)}`,
    `  Cause: ${cut(lesson.cause)}`,
    `  Do: ${cut(lesson.do)}`,
  ];
}

/**
 * The line of the start context that says that there are lessons, or none where there is no lesson yet. It names no
 * topic and no store, so that it weighs the same however many a project gathers and wherever they are: a work is
 * shown its own lessons as it opens, and the command names the topics, each with its store.
 */
export function lessonsLine(topics: Record<Store, string[]>): string[] {
  if (STORES.every((store) => topics[store].length === 0)) return [];
  return ["- Earlier work left lessons: `honsha lesson find` names their topics, and with words it searches them."];
}
