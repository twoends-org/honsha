// What a review of the upkeep reads of the lessons: the files that are wrong, the lessons that say the same, those that
// speak of a tool at another version than the one here, and those that were learnt since the last review.

import { join } from "node:path";
import { git } from "../../base/git.ts";
import type { UpkeepLines } from "../../base/module.ts";
import { homeFolder } from "../../base/paths.ts";
import type { Project } from "../../base/project.ts";
import { allModules } from "../../base/registry.ts";
import { bareText, cut, linesOf, oneLine, slashes } from "../../base/text.ts";
import { GIT, toolVersion } from "../../base/tools.ts";
import { topicsOf } from "./lesson.ts";
import { LESSONS_FOLDER, MACHINE_LESSONS, parseTopic, type Store, STORES, topicProblems } from "./lessons.ts";
import type { Line } from "../../base/report.ts";

export interface PlacedLesson {
  store: Store;
  topic: string;
  heading: string;
  symptom: string;
}

/** A topic with its store, in words. */
const placeOf = (store: Store, topic: string): string =>
  `${store === "shared" ? "the shared lessons'" : `the ${store}'s`} \`${topic}\``;

/** The lessons that hold one symptom, together, for each symptom that more than one holds. */
export function doubles(lessons: PlacedLesson[]): PlacedLesson[][] {
  const groups = Map.groupBy(lessons, ({ symptom }) => bareText(symptom));
  // A symptom that says nothing is none, and so no two lessons share it.
  groups.delete("");
  return [...groups.values()].filter((group) => group.length > 1);
}

interface NamedTool {
  /** Its name as the plugin writes it. */
  name: string;
  /** Its name as a text may write it, as a part of a pattern. */
  written: string;
  /** Whether one number alone is a version of it, as people write `Node 26`: of another it is a count of something. */
  whole?: true;
}

/** The programs that the plugin runs, whichever module gives them. */
const PROGRAMS = [GIT, ...allModules().flatMap(({ tools }) => tools ?? [])];

/** The tools that the plugin itself asks for their version: a lesson on another is the session's to judge. */
export const TOOLS: NamedTool[] = [
  ...PROGRAMS.map(({ name }) => ({ name, written: name })),
  { name: "Node.js", written: String.raw`node(?:\.js)?`, whole: true },
  { name: "Claude Code", written: String.raw`claude\scode` },
];

/** The versions of a tool that a text names, right after its name, each once. */
export function versionsNamed(text: string, { written, whole }: NamedTool): string[] {
  const numbers = whole === true ? String.raw`\d+(?:\.\d+)*` : String.raw`\d+(?:\.\d+)+`;
  const pattern = new RegExp(
    String.raw`(?<![\p{L}\p{N}_./-])${written}\s(?:version\s)?v?(${numbers})(?![\p{L}\p{N}])`,
    "giu",
  );
  return [...new Set([...text.matchAll(pattern)].map(([, version = ""]) => version))];
}

/** Whether the version that a text names is the one that runs, as far as the two both say it: `26` is `26.13.0`. */
function isVersion(named: string, running: string): boolean {
  const [one, other] = [named.split("."), running.split(".")];
  return one.slice(0, other.length).every((part, at) => part === other[at]);
}

/** The version of a tool that runs here, by its name in `TOOLS`, or null where it does not answer. */
function versionHere(tool: string): string | null {
  if (tool === "Node.js") return process.versions.node;
  if (tool === "Claude Code") return toolVersion({ version: "claude --version" });
  const asked = PROGRAMS.find(({ name }) => name === tool);
  return asked === undefined ? null : toolVersion(asked);
}

/** A lesson, whole, with where it is. */
type LessonText = PlacedLesson & { text: string };

/**
 * A line for each tool of which lessons name versions, and none that runs here: what a lesson says of it may have
 * changed since. A tool that no lesson names with a version is not asked for its own, and one that does not answer
 * leaves nothing to compare: whether it is there is the doctor's to say.
 */
function otherVersions(lessons: LessonText[], versionOf: (tool: string) => string | null): string[] {
  return TOOLS.flatMap((tool) => {
    const naming = lessons
      .map((lesson) => ({ ...lesson, versions: versionsNamed(lesson.text, tool) }))
      .filter(({ versions }) => versions.length > 0);
    const running = naming.length === 0 ? null : versionOf(tool.name);
    if (running === null) return [];
    const places = naming
      .map((lesson) => ({ ...lesson, versions: lesson.versions.filter((version) => !isVersion(version, running)) }))
      .filter(({ versions }) => versions.length > 0)
      .map(({ store, topic, heading, versions }) => `${placeOf(store, topic)}, ${heading} (${versions.join(", ")})`);
    return places.length === 0
      ? []
      : [`${tool.name} is ${running} here, and these lessons name another version: ${places.join("; ")}`];
  });
}

/** What is wrong with the files of a store, each problem after the name of its file. */
const wrongIn = (root: string, store: Store, named: (topic: string, problem: string) => string): string[] =>
  topicsOf(root, store).flatMap(({ topic, text }) => topicProblems(text).map((problem) => named(topic, problem)));

/** A symptom that more than one lesson holds, with where each is. */
function doubleText(group: PlacedLesson[]): string {
  const places = group.map(({ store, topic, heading }) => `${placeOf(store, topic)}, ${heading}`);
  return `"${cut(group[0]?.symptom ?? "")}": ${places.join("; ")}`;
}

/** The lessons of a store, each whole. */
const lessonsIn = (root: string, store: Store): LessonText[] =>
  topicsOf(root, store).flatMap(({ topic, text }) => placed(store, topic, text));

const placed = (store: Store, topic: string, text: string): LessonText[] =>
  parseTopic(text).map(({ heading, symptom, cause, do: advice }) => ({
    store,
    topic,
    heading,
    symptom,
    text: [symptom, cause, advice].join("\n"),
  }));

/** The project's lessons that its files did not hold, as they are, at a commit. */
function learntSince(root: string, lessons: LessonText[], since: string | null): LessonText[] {
  if (since === null) return lessons;
  const then = new Map<string, Set<string>>();
  const heldThen = (topic: string): Set<string> => {
    const known =
      then.get(topic) ??
      new Set(
        placed("project", topic, git(root, "show", `${since}:${LESSONS_FOLDER}/${topic}.md`) ?? "").map(
          ({ text }) => text,
        ),
      );
    then.set(topic, known);
    return known;
  };
  return lessons.filter(({ topic, text }) => !heldThen(topic).has(text));
}

function lessonLine({ topic, heading, symptom }: LessonText): Line {
  const lesson = `${heading}: ${cut(symptom)}`;
  return { line: `lesson   ${oneLine(`${topic}, ${lesson}`)}`, about: "lesson", topic, lesson: oneLine(lesson) };
}

const isOwn = ({ store }: PlacedLesson): boolean => store === "project";

/** The versions are others in the tests. */
export function upkeepOfLessons(project: Project, since: string | null, versionOf = versionHere): UpkeepLines {
  const { root } = project;
  const lessons = STORES.flatMap((store) => lessonsIn(root, store));
  const [own, others] = [lessons.filter(isOwn), lessons.filter((each) => !isOwn(each))];
  const shared = doubles(lessons);
  const learnt = learntSince(root, own, since);
  return {
    project: [
      ...linesOf(
        "wrong",
        wrongIn(root, "project", (topic, problem) => `${LESSONS_FOLDER}/${topic}.md: ${problem}`),
        "no file of the project's lessons is wrong",
      ),
      ...linesOf(
        "double",
        shared.filter((group) => group.some(isOwn)).map(doubleText),
        "no other lesson holds the symptom of one of the project's",
      ),
      ...linesOf(
        "old",
        otherVersions(own, versionOf),
        "no lesson of the project names a tool at another version than the one here",
      ),
      ...(learnt.length === 0 ? linesOf("lesson", [], "the project learnt no lesson since") : learnt.map(lessonLine)),
    ],
    machine: [
      ...linesOf(
        "wrong",
        wrongIn(root, "machine", (topic, problem) => {
          const file = slashes(join(homeFolder(), MACHINE_LESSONS, `${topic}.md`));
          return `the machine's lessons of \`${topic}\`: ${problem} (${file})`;
        }),
        "no file of the machine's lessons is wrong",
      ),
      ...linesOf(
        "double",
        shared.filter((group) => !group.some(isOwn)).map(doubleText),
        "no symptom is in two lessons of the machine and of the shared folders",
      ),
      ...linesOf(
        "old",
        otherVersions(others, versionOf),
        "no lesson of the machine or of a shared folder names a tool at another version than the one here",
      ),
    ],
  };
}
