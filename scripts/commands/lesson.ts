// `honsha lesson add` and `honsha lesson find`: writing a lesson down in its fixed form, and finding the lessons that
// bear on a piece of work. The project's lessons are files of the repository, committed with the work that learnt
// them. The machine's and the hub's are in the hub that the machine names: the machine's in a folder that git does
// not read, written from any project, and the hub's as files of the hub's repository, written there alone.

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { git } from "../lib/git.ts";
import { hubHere, isFile, isFolder } from "../lib/hub.ts";
import {
  addLesson,
  checkTopic,
  HUB_LESSONS,
  isStore,
  isTopic,
  LESSONS_FOLDER,
  MACHINE_LESSONS,
  parseFields,
  parseTopic,
  shownLesson,
  STORES,
  TOPIC_CAP,
  wordsHeld,
  type Store,
} from "../lib/lessons.ts";
import { currentWork, projectAt, type Log } from "../lib/project.ts";
import { isClosed } from "../lib/work.ts";

/** The folder of a store's topics, or null for the machine's and the hub's where the machine names no hub. */
function storeFolder(root: string, store: Store): string | null {
  if (store === "project") return join(root, LESSONS_FOLDER);
  const hub = hubHere();
  if (hub === null) return null;
  return store === "hub" ? join(hub, HUB_LESSONS) : join(hub, HUB_LESSONS, MACHINE_LESSONS);
}

/** What a reading gives, or null where it cannot be read. */
function read<Read>(reading: () => Read): Read | null {
  try {
    return reading();
  } catch {
    return null;
  }
}

/**
 * The topics of a store, in order, each with the text of its file. A file whose name is no topic's is none: a hub's
 * folder of lessons may hold what its owner put there. Neither is what cannot be read: a session starts, and a work
 * opens, whatever a store holds.
 */
function topicsOf(root: string, store: Store): { topic: string; text: string }[] {
  const folder = storeFolder(root, store);
  if (folder === null || !isFolder(folder)) return [];
  return (read(() => readdirSync(folder)) ?? [])
    .filter((file) => file.endsWith(".md") && isTopic(file.slice(0, -".md".length)) && isFile(join(folder, file)))
    .toSorted()
    .flatMap((file) => {
      const text = read(() => readFileSync(join(folder, file), "utf8"));
      return text === null ? [] : [{ topic: file.slice(0, -".md".length), text }];
    });
}

/** The names of the topics that hold a lesson, by store: the start context says whether there is any. */
export function lessonTopics(root: string): Record<Store, string[]> {
  const named = (store: Store): string[] =>
    topicsOf(root, store)
      .filter(({ text }) => parseTopic(text).length > 0)
      .map(({ topic }) => topic);
  return { project: named("project"), machine: named("machine"), hub: named("hub") };
}

/**
 * The folder that a lesson of this store is written in, which is there for the machine's and the hub's only where the
 * machine names a hub whose folder is there. A lesson of the hub's is a file of the hub's repository, and so it is
 * written in that repository alone, as a project's is in its own.
 */
function writtenIn(root: string, store: Store, topic: string): string {
  if (store === "project") return join(root, LESSONS_FOLDER);
  const hub = hubHere();
  if (store === "machine") {
    const kept = "the machine's lessons are kept in the hub";
    if (hub === null) throw new Error(`${kept}, and this machine names none: \`honsha hub <folder>\` names one`);
    if (!isFolder(hub)) throw new Error(`${kept}, and its folder is not there: \`honsha doctor\` says where it was`);
    return machineStore(hub, topic);
  }
  if (hub === null) throw new Error("this machine names no hub: `honsha hub <folder>` names one");
  // The two paths may name one folder in two ways, through a link or a short name: compare what they lead to.
  if (!isFolder(hub) || relative(realpathSync.native(root), realpathSync.native(hub)) !== "") {
    throw new Error(
      "the hub's lessons are written in the hub's own repository, with a work of it. Write this one as the project's " +
        "(`honsha lesson add project <topic>`), and tell the person that it may hold for other projects",
    );
  }
  return join(hub, HUB_LESSONS);
}

/**
 * Makes the folder of the machine's lessons, and has git read nothing of it: what is true of one machine is no file
 * of the hub's repository, and a session that works on a project writes none there. It refuses a folder that leads
 * elsewhere, and a topic that git reads all the same.
 */
function machineStore(hub: string, topic: string): string {
  const folder = join(hub, HUB_LESSONS, MACHINE_LESSONS);
  mkdirSync(folder, { recursive: true });
  if (relative(join(realpathSync.native(hub), HUB_LESSONS, MACHINE_LESSONS), realpathSync.native(folder)) !== "") {
    throw new Error(
      `the machine's lessons are kept in ${folder.replaceAll("\\", "/")}, and that path leads to another folder`,
    );
  }
  const ignore = join(folder, ".gitignore");
  if (!existsSync(ignore)) writeFileSync(ignore, "*\n");
  const file = `${HUB_LESSONS}/${MACHINE_LESSONS}/${topic}.md`;
  const inRepository = git(hub, "rev-parse", "--is-inside-work-tree") === "true";
  if (inRepository && git(hub, "check-ignore", "--quiet", file) === null) {
    throw new Error(
      `git reads ${file} in the hub, and the machine's lessons are no file of its repository: the \`.gitignore\` of ` +
        "their folder must hold `*`, and git must track no file there",
    );
  }
  return folder;
}

/** `fields` is the lesson as its author gives it, on three lines. `today` is the day, as `2026-12-06`. */
export function lessonAdd(folder: string, store: string, topic: string, fields: string, today: string, log: Log): void {
  const { root } = projectAt(folder);
  if (!isStore(store)) {
    throw new Error(
      `a lesson is the project's, the machine's or the hub's: "${store}" is none of ${STORES.join(", ")}`,
    );
  }
  checkTopic(topic);
  const lesson = parseFields(fields);
  const target = writtenIn(root, store, topic);

  let heading = today;
  if (store !== "machine") {
    // Such a lesson is a file of the repository, and nothing changes there outside a work.
    const work = currentWork(root);
    if (isClosed(work.text)) {
      const whose = store === "project" ? "a project's lesson" : "a lesson of the hub's";
      throw new Error(`${work.path} is closed, and ${whose} is committed with an open work`);
    }
    heading = `${today}, ${work.name}`;
  }

  const file = join(target, `${topic}.md`);
  const others = topicsOf(root, store).map((each) => each.topic);
  let text: string;
  try {
    text = addLesson(existsSync(file) ? readFileSync(file, "utf8") : null, topic, { heading, ...lesson });
  } catch (error) {
    // A refusal sends its reader to the topic's file, and the machine's is no file of the project: say where it is.
    throw new Error(`${error instanceof Error ? error.message : String(error)} (${file.replaceAll("\\", "/")})`, {
      cause: error,
    });
  }
  mkdirSync(target, { recursive: true });
  writeFileSync(file, text);

  const shown: Record<Store, string> = {
    project: `${LESSONS_FOLDER}/${topic}.md`,
    machine: `${topic}.md, in the machine's lessons`,
    hub: `${HUB_LESSONS}/${topic}.md`,
  };
  log(`added    ${shown[store]} (${parseTopic(text).length} of ${TOPIC_CAP})`);
  if (!others.includes(topic) && others.length > 0) {
    log(`"${topic}" is a new topic. If the lesson belongs to one of these, move it there: ${others.join(", ")}.`);
  }
  if (store !== "machine") log("Commit it with the work.");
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
