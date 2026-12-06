// A lesson is what a piece of work paid to learn, written so that the next one does not pay again: what was seen, why
// it happened, what to do. Lessons are kept by topic, one file for each, in two stores: the project's, committed with
// the work that learnt it, and the machine's, for what is true of the tools here and of no project. This file holds
// the parts that work on text alone.

/** Where a project keeps its lessons, from its root. */
export const LESSONS_FOLDER = "docs/lessons";

/** The most lessons that a topic holds. A full topic is rewritten before it grows: two lessons become one, or one goes. */
export const TOPIC_CAP = 10;

/** The most characters of one field. A lesson that needs more is two lessons, or a document of the project. */
export const FIELD_LIMIT = 300;

export const STORES = ["project", "machine"] as const;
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

export function checkTopic(topic: string): void {
  if (!TOPIC.test(topic) || topic.length > TOPIC_LIMIT) {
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

/** The lessons of a topic's file. A lesson is a `## ` heading and what follows it; a field that is not there is empty. */
export function parseTopic(text: string): Lesson[] {
  const lessons: Lesson[] = [];
  for (const line of text.split(/\r?\n/)) {
    const heading = /^## (.+)$/.exec(line)?.[1];
    if (heading !== undefined) {
      lessons.push({ heading: heading.trim(), symptom: "", cause: "", do: "" });
      continue;
    }
    const last = lessons.at(-1);
    const [, field, value = ""] = /^- (Symptom|Cause|Do): (.*)$/.exec(line) ?? [];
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

const alike = (one: string, other: string): boolean =>
  one.toLowerCase().replace(/\W+/g, " ").trim() === other.toLowerCase().replace(/\W+/g, " ").trim();

/** The text of a topic's file with one more lesson at its end. `text` is null where the topic has no file yet. */
export function addLesson(text: string | null, topic: string, lesson: Lesson): string {
  const before = text === null ? [] : parseTopic(text);
  if (before.length >= TOPIC_CAP) {
    throw new Error(
      `the topic "${topic}" holds ${before.length} lessons, and ${TOPIC_CAP} is the most: rewrite its file first, so that two ` +
        "lessons become one or one that no longer holds goes, then add this one",
    );
  }
  const same = before.find((each) => alike(each.symptom, lesson.symptom));
  if (same !== undefined)
    throw new Error(
      `the topic "${topic}" holds this symptom already, under "${same.heading}": correct that lesson in its file instead`,
    );
  const head = text === null ? `# Lessons: ${topic}` : text.replaceAll("\r\n", "\n").trimEnd();
  return `${[head, "", ...renderLesson(lesson)].join("\n")}\n`;
}

/** How many of these words a lesson holds, in its topic or in its text, whatever their case. */
export function wordsHeld(topic: string, lesson: Lesson, words: string[]): number {
  const text = [topic, lesson.symptom, lesson.cause, lesson.do].join("\n").toLowerCase();
  return words.filter((word) => text.includes(word.toLowerCase())).length;
}

/** A lesson as `honsha lesson find` prints it. */
export function shownLesson(topic: string, store: Store, lesson: Lesson): string[] {
  return [
    `${topic} (${store}), ${lesson.heading}`,
    `  Symptom: ${lesson.symptom}`,
    `  Cause: ${lesson.cause}`,
    `  Do: ${lesson.do}`,
  ];
}

/** The most topics that the start context names of one store. */
const NAMED_TOPICS = 8;

function named(topics: string[]): string {
  if (topics.length <= NAMED_TOPICS) return topics.join(", ");
  return `${topics.slice(0, NAMED_TOPICS).join(", ")}, and ${topics.length - NAMED_TOPICS} more`;
}

/** The line of the start context that says where the lessons are, or none where there is no lesson yet. */
export function lessonsLine(project: string[], machine: string[]): string[] {
  if (project.length === 0 && machine.length === 0) return [];
  const stores = [
    ...(project.length > 0 ? [`of this project: ${named(project)}`] : []),
    ...(machine.length > 0 ? [`of this machine: ${named(machine)}`] : []),
  ];
  return [
    `- Earlier work left lessons: a work is shown its own as it opens, and \`honsha lesson find <words>\` looks further. Topics ${stores.join("; ")}.`,
  ];
}
