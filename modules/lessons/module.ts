// The module `lessons`: what a mistake taught, written in one form and found again before the next change.

import { createRequire } from "node:module";
import { dayOf } from "../../base/days.ts";
import { piped } from "../../base/input.ts";
import type { Module } from "../../base/module.ts";

const load = createRequire(import.meta.url);
const lesson = () => load("./lesson.ts") as typeof import("./lesson.ts");
const shared = () => load("./shared.ts") as typeof import("./shared.ts");

const lessons: Module = {
  name: "lessons",
  title: "the lessons that earlier changes left",
  competences: [
    "A lesson in one form, a symptom, a cause and what to do, ten to a topic at most",
    "Three stores: the project's, committed with the change that learnt it; the machine's; the folders that the person shares, which every project reads",
    "The search of the lessons before a change begins",
    "The conflicts of two changes that each added a lesson, mended",
  ],
  without: "no lesson is written, searched or told to a session; the files of the earlier ones stay",
  documents: ["docs/lessons"],
  start: ({ root }) => lesson().lessonsLine(root),
  opening: ({ root }) => lesson().lessonsToSearch(root),
  ending: ({ root }, change) => lesson().lessonsOfChange(root, change.name),
  doctor: { machine: (home) => lesson().sharedLines(home) },
  upkeep: (project, since) => (load("./upkeep.ts") as typeof import("./upkeep.ts")).upkeepOfLessons(project, since),
  texts: ({ root }) => lesson().lessonTexts(root),
  merges: [
    {
      mends: (root, path) => lesson().isLessonsTopic(root, path),
      mend: (base, ours, theirs) =>
        (load("./lessons.ts") as typeof import("./lessons.ts")).mendTopic(base, ours, theirs),
      said: "the lessons of both sides",
    },
  ],
  commands: [
    {
      name: "lesson add",
      takes: "project|machine|shared <topic>   (on stdin, one line each: Symptom: … / Cause: … / Do: …)",
      summary:
        "Write a lesson down: the project's, committed with the open change; this machine's, for what is true of its tools; or, in the repository that holds a shared folder, a shared one.",
      run(args, folder, log) {
        const [store, topic, ...more] = args;
        if (store === undefined || topic === undefined || more.length > 0) {
          throw new Error("lesson add takes the store, project, machine or shared, and one topic, such as build");
        }
        lesson().lessonAdd(folder, store, topic, piped("the lesson"), dayOf(new Date()), log);
      },
    },
    {
      name: "lesson find",
      takes: "[word…]",
      summary:
        "Print the ten lessons, of the project's, the machine's and the shared ones, that hold the most of the words, and before its equals one whose topic is a word given. With no word, name the topics.",
      run: (args, folder, log) => lesson().lessonFind(folder, args, log),
    },
    {
      name: "lesson share",
      takes: "[folder]",
      summary:
        "Name the folders of lessons that every project on this machine reads. With a folder, on the person's word: add it to them.",
      run(args, folder, log) {
        if (args.length > 1) throw new Error("lesson share takes one folder at most");
        shared().share(folder, args[0], log);
      },
    },
    {
      name: "lesson unshare",
      takes: "<folder>",
      summary:
        "On the person's word: have no project read the lessons of a folder any longer. The folder stays as it is.",
      run(args, folder, log) {
        const [given, ...more] = args;
        if (given === undefined || more.length > 0) throw new Error("lesson unshare takes one folder");
        shared().unshare(folder, given, log);
      },
    },
  ],
};

export default lessons;
