// `honsha lesson add` and `honsha lesson find`: writing a lesson down in its fixed form, and finding the lessons that
// bear on a piece of work. The project's lessons are files of the repository, committed with the work that learnt
// them; the machine's are in the plugin's own folder on this machine, and belong to no repository.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  addLesson,
  checkTopic,
  isStore,
  LESSONS_FOLDER,
  parseFields,
  parseTopic,
  shownLesson,
  STORES,
  TOPIC_CAP,
  wordsHeld,
  type Store,
} from "../lib/lessons.ts";
import { currentWork, machineFolder, projectAt, type Log } from "../lib/project.ts";
import { isClosed } from "../lib/work.ts";

/** The folder of a store's topics, or null for the machine's where no session has named it yet. */
function storeFolder(root: string, store: Store): string | null {
  if (store === "project") return join(root, LESSONS_FOLDER);
  const machine = machineFolder(root);
  return machine === null ? null : join(machine, "lessons");
}

/** The topics of a store, in order, each with the text of its file. */
function topicsOf(root: string, store: Store): { topic: string; text: string }[] {
  const folder = storeFolder(root, store);
  if (folder === null || !existsSync(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith(".md"))
    .toSorted()
    .map((file) => ({ topic: file.replace(/\.md$/, ""), text: readFileSync(join(folder, file), "utf8") }));
}

/** The names of the topics that hold a lesson, by store: the start context says whether there is any. */
export function lessonTopics(root: string): Record<Store, string[]> {
  const named = (store: Store): string[] =>
    topicsOf(root, store)
      .filter(({ text }) => parseTopic(text).length > 0)
      .map(({ topic }) => topic);
  return { project: named("project"), machine: named("machine") };
}

/** `fields` is the lesson as its author gives it, on three lines. `today` is the day, as `2026-12-06`. */
export function lessonAdd(folder: string, store: string, topic: string, fields: string, today: string, log: Log): void {
  const { root } = projectAt(folder);
  if (!isStore(store))
    throw new Error(`a lesson is the project's or the machine's: "${store}" is neither of ${STORES.join(", ")}`);
  checkTopic(topic);
  const lesson = parseFields(fields);

  let heading = today;
  if (store === "project") {
    // A project's lesson is a file of the repository, and nothing changes there outside a work.
    const work = currentWork(root);
    if (isClosed(work.text))
      throw new Error(`${work.path} is closed, and a project's lesson is committed with an open work`);
    heading = `${today}, ${work.name}`;
  }
  const target = storeFolder(root, store);
  if (target === null)
    throw new Error(
      "the machine's lessons have no folder yet: it is named when a session with the plugin starts in this repository",
    );

  const file = join(target, `${topic}.md`);
  const others = topicsOf(root, store).map((each) => each.topic);
  let text: string;
  try {
    text = addLesson(existsSync(file) ? readFileSync(file, "utf8") : null, topic, { heading, ...lesson });
  } catch (error) {
    // A refusal sends its reader to the topic's file, and the machine's is in no repository: say where it is.
    throw new Error(`${error instanceof Error ? error.message : String(error)} (${file.replaceAll("\\", "/")})`, {
      cause: error,
    });
  }
  mkdirSync(target, { recursive: true });
  writeFileSync(file, text);

  const shown = store === "project" ? `${LESSONS_FOLDER}/${topic}.md` : `${topic}.md, in the machine's lessons`;
  log(`added    ${shown} (${parseTopic(text).length} of ${TOPIC_CAP})`);
  if (!others.includes(topic) && others.length > 0) {
    log(`"${topic}" is a new topic. If the lesson belongs to one of these, move it there: ${others.join(", ")}.`);
  }
  if (store === "project") log("Commit it with the work.");
}

/** The most lessons that one search prints: what holds the most words is among them. */
const SHOWN_LESSONS = 10;

/** The lessons that hold any of these words, each as it is printed: the one that holds the most comes first. */
function lessonsHolding(root: string, words: string[]): { held: number; lines: string[] }[] {
  return STORES.flatMap((store) =>
    topicsOf(root, store).flatMap(({ topic, text }) =>
      parseTopic(text).map((lesson) => ({
        held: wordsHeld(topic, lesson, words),
        lines: shownLesson(topic, store, lesson),
      })),
    ),
  )
    .filter(({ held }) => held > 0)
    .toSorted((one, other) => other.held - one.held);
}

/** The most lessons that a work is shown when it opens. */
const SHOWN_TO_A_WORK = 5;

/**
 * What a work is told of the lessons when it opens, so that nobody has to remember to look: those that hold a word of
 * its name, or that none does, and nothing where no lesson is written yet. The words of two letters or fewer say
 * nothing of a work.
 */
export function lessonsForWork(root: string, name: string): string[] {
  if (STORES.every((store) => topicsOf(root, store).length === 0)) return [];
  const further = "`honsha lesson find <words>` looks further, with the words of the person's request.";
  const words = [...new Set(name.toLowerCase().split(/[^\p{L}\p{N}]+/u))].filter((word) => word.length > 2);
  const found = lessonsHolding(root, words).slice(0, SHOWN_TO_A_WORK);
  if (found.length === 0) return [`No lesson holds a word of this work's name. ${further}`];
  return [
    "Earlier work left these lessons, which hold a word of this work's name. Read them before you plan:",
    ...found.flatMap(({ lines }) => ["", ...lines]),
    "",
    further,
  ];
}

/** With no word it names the topics; with words it prints the lessons that hold any of them, the closest first. */
export function lessonFind(folder: string, words: string[], log: Log): void {
  const { root } = projectAt(folder);
  if (words.length === 0) {
    const lines = STORES.flatMap((store) => {
      const topics = topicsOf(root, store).map(({ topic, text }) => `${topic} (${parseTopic(text).length})`);
      return topics.length > 0 ? [`${store}: ${topics.join(", ")}`] : [];
    });
    for (const line of lines.length > 0 ? lines : ["No lesson is written yet."]) log(line);
    return;
  }
  const found = lessonsHolding(root, words);
  if (found.length === 0)
    return log(`No lesson holds any of: ${words.join(" ")}. \`honsha lesson find\` alone names the topics.`);
  found.slice(0, SHOWN_LESSONS).forEach(({ lines }, index) => {
    if (index > 0) log("");
    for (const line of lines) log(line);
  });
  if (found.length > SHOWN_LESSONS) {
    log("");
    log(`And ${found.length - SHOWN_LESSONS} more that hold fewer of the words: give fewer words, or a topic's name.`);
  }
}
