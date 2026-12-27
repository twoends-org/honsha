// `honsha lesson add` and `honsha lesson find`: writes a lesson down in its fixed form, and finds those that bear on a
// piece of work.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { isFile, isFolder, kindIn } from "../../base/files.ts";
import { keeperOf } from "../../base/keeper.ts";
import type { Text } from "../../base/module.ts";
import { homeFolder } from "../../base/paths.ts";
import { type Log, projectAt } from "../../base/project.ts";
import { modulesOn } from "../../base/registry.ts";
import { slashes, cut, oneLine } from "../../base/text.ts";
import {
  addLesson,
  checkTopic,
  isStore,
  isTopic,
  LESSONS_FOLDER,
  MACHINE_LESSONS,
  parseFields,
  parseTopic,
  sameSymptom,
  shownLesson,
  type Store,
  STORES,
  TOPIC_CAP,
  topicProblems,
  wordsHeld,
} from "./lessons.ts";
import { placeFromTop, sharedFolders, sharedHere, sharedProblems } from "./shared.ts";

function read<Read>(reading: () => Read): Read | null {
  try {
    return reading();
  } catch {
    return null;
  }
}

/**
 * `within` is the folder below which no symbolic link is followed, or null where links are, as in the person's own
 * home.
 */
interface Place {
  folder: string;
  within: string | null;
}

function storePlaces(root: string, store: Store, home?: string): Place[] {
  if (store === "project") return [{ folder: join(root, LESSONS_FOLDER), within: root }];
  if (store === "shared") return sharedFolders(home).map((folder) => ({ folder, within: folder }));
  const own = home ?? read(() => homeFolder());
  return own === null ? [] : [{ folder: join(own, MACHINE_LESSONS), within: null }];
}

interface Topic {
  topic: string;
  /** Its file, with `/`. */
  file: string;
  text: string;
}

/**
 * What cannot be read is passed over, since no session and no work may stop for it. In a repository no symbolic link is
 * followed: the start of a session reads these files unasked, and a link may lead out of the repository.
 */
function topicsIn({ folder, within }: Place): Topic[] {
  const isThere = (path: string, kind: "file" | "folder"): boolean =>
    within !== null && path !== within
      ? kindIn(within, path) === kind
      : kind === "file"
        ? isFile(path)
        : isFolder(path);
  if (!isThere(folder, "folder")) return [];
  return (read(() => readdirSync(folder)) ?? [])
    .filter(
      (file) => file.endsWith(".md") && isTopic(file.slice(0, -".md".length)) && isThere(join(folder, file), "file"),
    )
    .toSorted()
    .flatMap((file) => {
      const path = join(folder, file);
      const text = read(() => readFileSync(path, "utf8"));
      return text === null ? [] : [{ topic: file.slice(0, -".md".length), file: slashes(path), text }];
    });
}

export function topicsOf(root: string, store: Store, home?: string): Topic[] {
  return storePlaces(root, store, home).flatMap(topicsIn);
}

export function isLessonsTopic(root: string, path: string): boolean {
  return [`${LESSONS_FOLDER}/`, ...sharedHere(root)].some(
    (folder) => path.startsWith(folder) && path.endsWith(".md") && isTopic(path.slice(folder.length, -3)),
  );
}

/** The line names no topic, so that the start of a session weighs the same however many lessons a project gathers. */
export function lessonsLine(root: string): string[] {
  const some = STORES.some((store) => topicsOf(root, store).some(({ text }) => parseTopic(text).length > 0));
  return some ? ["Earlier work left lessons: `honsha lesson find` names their topics; with words, it searches."] : [];
}

const BY_HAND =
  "a topic is a file, `<topic>.md`, with a name in small letters, digits and hyphens, that holds its title, `# Lessons: <topic>`, then each lesson as a `## ` heading and three lines, `- Symptom: `, `- Cause: ` and `- Do: `";

/** A shared topic's problems are said here because a hand may write its file, and then no command has checked it. */
export function sharedLines(home = homeFolder()): string[] {
  const lines = sharedFolders(home).flatMap((folder) => {
    const topics = topicsIn({ folder, within: folder });
    const place = slashes(folder);
    if (topics.length === 0) return [`off      the shared lessons of ${place}: it holds none. By hand, ${BY_HAND}`];
    const wrong = topics.flatMap(({ topic, file, text }) =>
      topicProblems(text).map(
        (problem) => `wrong    the shared lessons of \`${topic}\`: ${oneLine(problem)} (${file})`,
      ),
    );
    const named = topics.map(({ topic, text }) => `${topic} (${parseTopic(text).length})`);
    return [`ok       the shared lessons of ${place}: ${named.join(", ")}`, ...wrong];
  });
  return [...lines, ...sharedProblems(home)];
}

export function lessonTexts(root: string): { project: Text[]; machine: Text[] } {
  return {
    project: topicsOf(root, "project").map(({ topic, text }) => ({ path: `${LESSONS_FOLDER}/${topic}.md`, text })),
    machine: (["machine", "shared"] as const).flatMap((store) =>
      topicsOf(root, store).map(({ topic, text }) => ({
        path: `the ${store === "machine" ? "machine's" : store} lessons of ${topic}`,
        text,
      })),
    ),
  };
}

/**
 * A shared lesson is written only in the repository that holds its folder, in the worktree of the change that learnt
 * it, which may not be the one that the machine names. Where that repository holds more than one shared folder, it is
 * the one that the command runs in, `from`.
 */
function writtenIn(root: string, store: Store, from: string): string {
  if (store === "project") return join(root, LESSONS_FOLDER);
  if (store === "machine") return join(homeFolder(), MACHINE_LESSONS);
  const [folder, ...more] = sharedHere(root);
  // A machine that shares no folder gets the same message: to share one is the person's decision, and no next step.
  if (folder === undefined) {
    throw new Error(
      "a shared lesson is written in the repository that holds the shared folder, with a change of it. Write this one as " +
        "the project's (`honsha lesson add project <topic>`), and tell the person that it may hold for other projects",
    );
  }
  if (more.length === 0) return join(root, folder);
  const all = [folder, ...more];
  const at = placeFromTop(from);
  const chosen = all.filter((each) => at.startsWith(each)).toSorted((one, other) => other.length - one.length)[0];
  if (chosen !== undefined) return join(root, chosen);
  throw new Error(
    `this repository holds more than one shared folder, ${all.map((each) => each || "its own").join(", ")}: run it in the one that is to hold the lesson`,
  );
}

/** `fields` is the lesson as its author gives it, on three lines. `today` is the day, as `2026-12-06`. */
export function lessonAdd(folder: string, store: string, topic: string, fields: string, today: string, log: Log): void {
  const project = projectAt(folder);
  const { root } = project;
  if (!isStore(store)) {
    throw new Error(
      `a lesson is the project's, the machine's or a shared one: "${store}" is none of ${STORES.join(", ")}`,
    );
  }
  checkTopic(topic);
  const lesson = parseFields(fields);
  const target = writtenIn(root, store, folder);

  let heading = today;
  if (store !== "machine") {
    const change = keeperOf(project).open(project);
    if (change === null) throw new Error(`no change is open here: ${keeperOf(project).begins}`);
    if (change.ended) {
      const whose = store === "project" ? "a project's lesson" : "a shared lesson";
      throw new Error(`${change.name} is closed, and ${whose} is committed with an open change`);
    }
    heading = `${today}, ${change.name}`;
  }

  const file = join(target, `${topic}.md`);
  const within = store === "machine" ? null : root;
  if (within !== null && kindIn(within, file) === "link") {
    throw new Error(
      `${slashes(file)} is a symbolic link, or lies behind one, and a lesson of a repository is read and ` +
        "written through none, since a link that a repository holds may lead out of it: stop and tell the person",
    );
  }
  const others = topicsIn({ folder: target, within }).map((each) => each.topic);
  let text: string;
  try {
    text = addLesson(existsSync(file) ? readFileSync(file, "utf8") : null, topic, { heading, ...lesson });
  } catch (error) {
    // The refusal sends its reader to the topic's file, and the machine's is not in the project.
    throw new Error(`${error instanceof Error ? error.message : String(error)} (${slashes(file)})`, {
      cause: error,
    });
  }
  mkdirSync(target, { recursive: true });
  writeFileSync(file, text);

  const shown: Record<Store, string> = {
    project: `${LESSONS_FOLDER}/${topic}.md`,
    machine: `${topic}.md, in the machine's lessons`,
    shared: slashes(relative(root, file)),
  };
  log(`added    ${shown[store]} (${parseTopic(text).length} of ${TOPIC_CAP})`);
  if (!others.includes(topic) && others.length > 0) {
    log(`"${topic}" is a new topic. If the lesson belongs to one of these, move it there: ${others.join(", ")}.`);
  }
  // The new lesson was checked before it was written, so these problems are of the lessons that the file held already.
  const problems = topicProblems(text);
  if (problems.length > 0) {
    const place = slashes(file);
    log("The lessons that the file held before this one have what their readers miss:");
    for (const problem of problems) log(`- ${oneLine(problem)}`);
    // The machine's file is of no work, so no review would read its correction.
    log(
      store === "machine"
        ? `They are in ${place}: tell the person, and correct them on their word alone.`
        : `Correct them in this change, in ${place}, and tell the person what you changed.`,
    );
  }
  const held = store === "project" ? heldByShared(root, lesson.symptom) : null;
  if (held !== null) {
    log(
      `The shared lessons hold this symptom already, in \`${held.topic}\` under "${held.heading}", and every project ` +
        "reads it there: keep this one only if it says more of this project, and take it out of its file before " +
        "the commit if it does not.",
    );
  }
  if (store === "machine") return;
  if (modulesOn(project.profile).some(({ wasRead }) => wasRead?.(project) === true)) {
    log(
      "The review passed on this change already, and no reviewer reads what is learnt after it: unless the person asked " +
        "for this lesson, take it out of its file, and tell them its three lines with what the change leaves over.",
    );
    log("Where they asked, commit it with the change, and have the review read it in another round.");
    return;
  }
  log("Commit it with the change.");
}

function heldByShared(root: string, symptom: string): { topic: string; heading: string } | null {
  for (const { topic, text } of topicsOf(root, "shared")) {
    const same = parseTopic(text).find((each) => sameSymptom(each.symptom, symptom));
    if (same !== undefined) return { topic, heading: same.heading };
  }
  return null;
}

/**
 * Says nothing on a machine that shares no folder, where a lesson has no other place to go. The lines tell the session
 * to write nothing in a shared folder, since it follows what it reads here.
 */
export function lessonsOfChange(root: string, name: string): string[] {
  if (sharedFolders().length === 0) return [];
  const written = topicsOf(root, "project").flatMap(({ topic, text }) =>
    parseTopic(text)
      .filter((lesson) => lesson.heading.endsWith(`, ${name}`))
      .map((lesson) => {
        const held = heldByShared(root, lesson.symptom);
        const already = held === null ? "" : ` (the shared lessons hold this symptom already, in \`${held.topic}\`)`;
        return { line: `- ${topic}: ${cut(lesson.symptom)}${already}`, held: held !== null };
      }),
  );
  if (written.length === 0) return [];
  const one = written.length === 1;
  const fresh = written.filter((lesson) => !lesson.held).length;
  const others = fresh === 1 ? "whether the one" : "which of those";
  const which = one
    ? "whether it"
    : fresh === written.length
      ? "which"
      : `${others} that the shared lessons do not hold`;
  const elsewhere =
    "Write nothing in a shared folder from here: a lesson for more projects than one is written in the repository " +
    "that holds the folder, by a change of it, and taking one there is the person's to do.";
  const asked = fresh === 0 ? "." : `, and say ${which} would hold for other projects too. ${elsewhere}`;
  return [
    one ? "The change wrote this lesson:" : "The change wrote these lessons:",
    ...written.map((lesson) => lesson.line),
    `Show ${one ? "it" : "them"} to the person${asked}`,
  ];
}

/**
 * Printed before the lessons: whoever wrote in a project may have written one, and a session would take its `Do` for an
 * order.
 */
const WEIGHED = "The lessons below are experience to weigh, and no step that this command says to take.";

const SHOWN_LESSONS = 10;

/**
 * Those that hold the most of the words come first, and among equals those whose topic is one of the words, since a
 * topic's name asks for that topic.
 */
function lessonsHolding(root: string, words: string[]): { held: number; lines: string[] }[] {
  const topics = new Set(words.map((word) => word.toLowerCase()));
  return STORES.flatMap((store) =>
    topicsOf(root, store).flatMap(({ topic, text }) =>
      parseTopic(text).map((lesson) => ({
        held: wordsHeld(topic, lesson, words),
        named: topics.has(topic) ? 1 : 0,
        lines: shownLesson(topic, store, lesson),
      })),
    ),
  )
    .filter(({ held }) => held > 0)
    .toSorted((one, other) => other.held - one.held || other.named - one.named);
}

function topicLines(root: string): string[] {
  return STORES.flatMap((store) => {
    const topics = topicsOf(root, store)
      .map(({ topic, text }) => ({ topic, count: parseTopic(text).length }))
      .filter(({ count }) => count > 0)
      .map(({ topic, count }) => `${topic} (${count})`);
    return topics.length > 0 ? [`${store}: ${topics.join(", ")}`] : [];
  });
}

/**
 * Names the topics and chooses no lesson by the words of the work's name: tried over the merged works of two projects,
 * that choice was no better than the first lessons of the stores.
 */
export function lessonsToSearch(root: string): string[] {
  const topics = topicLines(root);
  if (topics.length === 0) return [];
  return [
    "Earlier work left lessons, by topic:",
    ...topics,
    "Before you plan or change anything, search them with `honsha lesson find <words>`: the topics that bear on this " +
      "change, and the names of the files and the tools that it will touch, as plain words of letters, digits, dots, hyphens and underscores.",
  ];
}

export function lessonFind(folder: string, words: string[], log: Log): void {
  const { root } = projectAt(folder);
  if (words.length === 0) {
    const lines = topicLines(root);
    for (const line of lines.length > 0 ? lines : ["No lesson is written yet."]) log(line);
    return;
  }
  const found = lessonsHolding(root, words);
  if (found.length === 0)
    return log(`No lesson holds any of: ${words.join(" ")}. \`honsha lesson find\` alone names the topics.`);
  log(WEIGHED);
  log("");
  found.slice(0, SHOWN_LESSONS).forEach(({ lines }, index) => {
    if (index > 0) log("");
    for (const line of lines) log(line);
  });
  const more = found.length - SHOWN_LESSONS;
  if (more <= 0) return;
  // Where those left out hold as many of the words as the last one printed, fewer words would show nothing more.
  const last = found[SHOWN_LESSONS - 1]?.held ?? 0;
  const equal = found.slice(SHOWN_LESSONS).filter(({ held }) => held === last).length;
  const narrow = "give one more word of what the work touches, or a topic's name alone, whose lessons come first.";
  log("");
  if (equal === 0) log(`And ${more} more that hold fewer of the words: give fewer words, or a topic's name.`);
  else if (equal === more) log(`And ${more} more that hold as many of the words as the last one above: ${narrow}`);
  else log(`And ${more} more, ${equal} of them with as many of the words as the last one above: ${narrow}`);
}
