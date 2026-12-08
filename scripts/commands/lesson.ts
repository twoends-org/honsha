// `honsha lesson add` and `honsha lesson find`: writing a lesson down in its fixed form, and finding the lessons that
// bear on a piece of work. The project's lessons are files of the repository, committed with the work that learnt
// them. The machine's are in the plugin's folder of the person's home, written from any project. The hub's are files
// of the repository of the hub that the machine names: every project reads them, and they are written there alone.

import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { hubHere, isFile, isFolder } from "../lib/hub.ts";
import {
  addLesson,
  checkTopic,
  cut,
  HUB_LESSONS,
  isStore,
  isTopic,
  LESSONS_FOLDER,
  MACHINE_LESSONS,
  parseFields,
  parseTopic,
  sameSymptom,
  shownLesson,
  STORES,
  TOPIC_CAP,
  wordsHeld,
  type Store,
} from "../lib/lessons.ts";
import { homeFolder } from "../lib/paths.ts";
import { currentWork, projectAt, type Log } from "../lib/project.ts";
import { isClosed } from "../lib/work.ts";

/** What a reading gives, or null where it cannot be read. */
function read<Read>(reading: () => Read): Read | null {
  try {
    return reading();
  } catch {
    return null;
  }
}

/**
 * The folder of a store's topics, or null where there is none to read: for the hub's where the machine names no hub,
 * and for the machine's where it can name no home.
 */
function storeFolder(root: string, store: Store): string | null {
  if (store === "project") return join(root, LESSONS_FOLDER);
  if (store === "machine") return read(() => join(homeFolder(), MACHINE_LESSONS));
  const hub = hubHere();
  return hub === null ? null : join(hub, HUB_LESSONS);
}

interface Topic {
  topic: string;
  text: string;
}

/**
 * The topics of a folder, in order, each with the text of its file. A file whose name is no topic's is none: a hub's
 * folder of lessons may hold what its owner put there. Neither is what cannot be read: a session starts, and a work
 * opens, whatever a store holds.
 */
function topicsIn(folder: string | null): Topic[] {
  if (folder === null || !isFolder(folder)) return [];
  return (read(() => readdirSync(folder)) ?? [])
    .filter((file) => file.endsWith(".md") && isTopic(file.slice(0, -".md".length)) && isFile(join(folder, file)))
    .toSorted()
    .flatMap((file) => {
      const text = read(() => readFileSync(join(folder, file), "utf8"));
      return text === null ? [] : [{ topic: file.slice(0, -".md".length), text }];
    });
}

function topicsOf(root: string, store: Store): Topic[] {
  return topicsIn(storeFolder(root, store));
}

/**
 * The folder of the hub's lessons and its topics: null where the machine of this home names no hub, or one whose
 * folder is gone, which `honsha doctor` says in the line of the hub.
 */
export function hubLessons(home?: string): { folder: string; topics: Topic[] } | null {
  const hub = hubHere(home);
  if (hub === null || !isFolder(hub)) return null;
  const folder = join(hub, HUB_LESSONS);
  return { folder, topics: topicsIn(folder) };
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
 * The folder that a lesson of this store is written in. A lesson of the hub's is a file of the hub's repository, and
 * so it is written in that repository alone, as a project's is in its own: a session that works on another project
 * writes nothing in the hub.
 */
function writtenIn(root: string, store: Store): string {
  if (store === "project") return join(root, LESSONS_FOLDER);
  if (store === "machine") return join(homeFolder(), MACHINE_LESSONS);
  const hub = hubHere();
  // A machine that names no hub hears what one with a hub does: how a hub is named is the person's, and no next step.
  // The two paths may name one folder in two ways, through a link or a short name: compare what they lead to.
  if (hub === null || !isFolder(hub) || relative(realpathSync.native(root), realpathSync.native(hub)) !== "") {
    throw new Error(
      "the hub's lessons are written in the hub's own repository, with a work of it. Write this one as the project's " +
        "(`honsha lesson add project <topic>`), and tell the person that it may hold for other projects",
    );
  }
  return join(hub, HUB_LESSONS);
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
  const target = writtenIn(root, store);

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
  // Every project reads the hub's lessons: one of the project's that says the same is read twice.
  const held = store === "project" ? heldByHub(root, lesson.symptom) : null;
  if (held !== null) {
    log(
      `The hub's lessons hold this symptom already, in \`${held.topic}\` under "${held.heading}", and every project ` +
        "reads it there: keep this one only if it says more of this project, and take it out of its file before " +
        "the commit if it does not.",
    );
  }
  if (store !== "machine") log("Commit it with the work.");
}

/** The lesson of the hub's that holds this symptom, or null. */
function heldByHub(root: string, symptom: string): { topic: string; heading: string } | null {
  for (const { topic, text } of topicsOf(root, "hub")) {
    const same = parseTopic(text).find((each) => sameSymptom(each.symptom, symptom));
    if (same !== undefined) return { topic, heading: same.heading };
  }
  return null;
}

/**
 * What `honsha work check` says of the lessons that a work wrote in the project, which their headings name: the
 * person hears of them before the close, and says which are for the hub. Nothing on a machine that has no hub, where
 * there is nowhere else for a lesson to hold. The session is told to write nothing there: what it reads here it
 * follows.
 */
export function lessonsOfWork(root: string, name: string): string[] {
  if (hubLessons() === null) return [];
  const written = topicsOf(root, "project").flatMap(({ topic, text }) =>
    parseTopic(text)
      .filter((lesson) => lesson.heading.endsWith(`, ${name}`))
      .map((lesson) => {
        const held = heldByHub(root, lesson.symptom);
        const already = held === null ? "" : ` (the hub's lessons hold this symptom already, in \`${held.topic}\`)`;
        return { line: `- ${topic}: ${cut(lesson.symptom)}${already}`, held: held !== null };
      }),
  );
  if (written.length === 0) return [];
  const one = written.length === 1;
  // What the hub holds already holds elsewhere: the question is of the others, and of none where there is no other.
  const fresh = written.filter((lesson) => !lesson.held).length;
  const others = fresh === 1 ? "whether the one" : "which of those";
  const which = one ? "whether it" : fresh === written.length ? "which" : `${others} that the hub does not hold`;
  const hub =
    "Write nothing in the hub from here: a lesson for more projects than one is written in the hub's own " +
    "repository, by a work of it, and taking one there is the person's to do.";
  const asked = fresh === 0 ? "." : `, and say ${which} would hold for other projects too. ${hub}`;
  return [
    one ? "The work wrote this lesson:" : "The work wrote these lessons:",
    ...written.map((lesson) => lesson.line),
    `Show ${one ? "it" : "them"} to the person${asked}`,
  ];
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
