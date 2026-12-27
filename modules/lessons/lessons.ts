// The lessons as text: the form of one, the file of a topic, and how a topic that two sides changed is mended.

import { bareText, cut, oneLine } from "../../base/text.ts";

export const LESSONS_FOLDER = "docs/lessons";

/** In the plugin's folder of the person's home. */
export const MACHINE_LESSONS = "lessons";

export const TOPIC_CAP = 10;

/** A lesson that needs more is two lessons, or a document of the project. */
export const FIELD_MAX_CHARS = 300;

export const STORES = ["project", "machine", "shared"] as const;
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

/** A file of a store under another name is no topic: a shared folder may hold its owner's notes. */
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
    else if (value.length > FIELD_MAX_CHARS)
      problems.push(`\`${field}:\` is ${value.length} characters long, and ${FIELD_MAX_CHARS} is the most`);
  }
  if (problems.length > 0) {
    throw new Error(
      `a lesson is three lines, ${FIELDS.map((each) => `\`${each}:\``).join(", ")}, each on one line:\n${problems.map((problem) => `- ${problem}`).join("\n")}`,
    );
  }
  return { symptom: found.get("Symptom") ?? "", cause: found.get("Cause") ?? "", do: found.get("Do") ?? "" };
}

const HEADING_LINE = /^## (.+)$/;
const FIELD_LINE = /^- (Symptom|Cause|Do): (.*)$/;

/** A field that a lesson lacks is empty. */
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

/** Case, spaces and punctuation do not count, and two empty symptoms are not the same. */
export const sameSymptom = (one: string, other: string): boolean =>
  bareText(one) !== "" && bareText(one) === bareText(other);

/**
 * The commands write no file with these problems, but a hand may. What stands under the title, before the first lesson,
 * is its author's and is no problem.
 */
export function topicProblems(text: string): string[] {
  const lessons = parseTopic(text);
  if (lessons.length === 0) {
    return ["it holds no lesson: a lesson is a `## ` heading and three lines, `- Symptom: `, `- Cause: ` and `- Do: `"];
  }
  // The lines that are no field, by the index of their lesson.
  const stray: string[][] = [];
  for (const line of text.split(/\r?\n/)) {
    if (HEADING_LINE.test(line)) stray.push([]);
    else if (line.trim() !== "" && !FIELD_LINE.test(line)) stray.at(-1)?.push(line.trim());
  }
  const problems =
    lessons.length > TOPIC_CAP ? [`it holds ${lessons.length} lessons, and ${TOPIC_CAP} is the most`] : [];
  // With its place, since two lessons of one day or of one work have the same heading.
  const named = (index: number): string => `lesson ${index + 1}, "${lessons[index]?.heading ?? ""}",`;
  // The first lesson of each symptom, by symptom: a hand may write a file of any length, so each lesson is read once.
  const first = new Map<string, number>();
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
    for (const field of FIELDS.filter((each) => held[each].length > FIELD_MAX_CHARS)) {
      problems.push(
        `in ${name} \`${field}\` is ${held[field].length} characters long, and its readers are shown the first ${FIELD_MAX_CHARS}`,
      );
    }
    const symptom = bareText(lesson.symptom);
    const same = first.get(symptom);
    if (symptom !== "" && same === undefined) first.set(symptom, index);
    if (same !== undefined) problems.push(`${name} holds the symptom of ${named(same).slice(0, -1)}`);
  });
  return problems;
}

/** `text` is null where the topic has no file yet. */
export function addLesson(text: string | null, topic: string, lesson: Lesson): string {
  const before = text === null ? [] : parseTopic(text);
  if (before.length >= TOPIC_CAP) {
    throw new Error(
      `the topic "${topic}" holds ${before.length} lessons, and ${TOPIC_CAP} is the most: keep the three lines of this one meanwhile. Show the person the ` +
        "topic and which two lessons would become one, or which no longer holds, and rewrite its file on their yes; " +
        "then add this one",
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

function partsOf(text: string): { head: string; lessons: string[] } {
  const head: string[] = [];
  const lessons: string[][] = [];
  for (const line of text.replaceAll("\r\n", "\n").split("\n")) {
    if (HEADING_LINE.test(line)) lessons.push([line]);
    else (lessons.at(-1) ?? head).push(line);
  }
  return { head: head.join("\n").trimEnd(), lessons: lessons.map((lines) => lines.join("\n").trimEnd()) };
}

const symptomsOf = (lessons: string[]): string[] =>
  lessons.flatMap((lesson) => parseTopic(lesson).map((each) => each.symptom));

interface MendedTopic {
  text: string;
  /** Why the file stays a conflict for the session to resolve, or null where it is mended. */
  unresolved: string | null;
}

/**
 * Mends a topic's file after a merge where both sides only added lessons: those brought in come first, then the work's
 * own. Gives null, for the session to judge, where a side changed or took out a lesson, or both changed what stands
 * before the first; `base` is null where both sides made the file.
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
      `it would hold ${lessons.length} lessons, and ${TOPIC_CAP} is the most: show the person the topic and which two lessons would become one, or which no longer holds, and rewrite it on their yes`,
    );
  }
  const theirsAdded = symptomsOf(brought.lessons.slice(had.length));
  for (const symptom of symptomsOf(added)) {
    if (theirsAdded.some((other) => sameSymptom(other, symptom)))
      reasons.push(`two lessons hold the symptom "${cut(symptom)}": make them one`);
  }
  return { text, unresolved: reasons.length === 0 ? null : reasons.join("; ") };
}

export function wordsHeld(topic: string, lesson: Lesson, words: string[]): number {
  const text = [topic, lesson.symptom, lesson.cause, lesson.do].join("\n").toLowerCase();
  return words.filter((word) => text.includes(word.toLowerCase())).length;
}

export function shownLesson(topic: string, store: Store, lesson: Lesson): string[] {
  return [
    `${topic} (${store}), ${cut(oneLine(lesson.heading))}`,
    `  Symptom: ${cut(oneLine(lesson.symptom))}`,
    `  Cause: ${cut(oneLine(lesson.cause))}`,
    `  Do: ${cut(oneLine(lesson.do))}`,
  ];
}
