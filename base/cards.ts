// The written practice, which the modules give as cards: one that every session receives as it starts, an index that
// says when to consider what, and those that a session asks for when its work calls for them. A review's pack carries
// them to the reviewers.

import { readFileSync } from "node:fs";
import type { Card, Module } from "./module.ts";
import { modulesOn } from "./registry.ts";

export const cardsOf = (modules: Module[], use: Card["use"]): Card[] =>
  modules.flatMap(({ cards }) => cards ?? []).filter((card) => card.use === use);

export const readCard = ({ file }: Card): string => readFileSync(file, "utf8");

/** The cards that an agent of the plugin holds a change or a project against, the short ones of the start first. */
export function cardsFor(profile: Parameters<typeof modulesOn>[0], agents: string[]): string[] {
  const modules = modulesOn(profile);
  return [...cardsOf(modules, "start"), ...cardsOf(modules, "index"), ...cardsOf(modules, "card")]
    .filter(({ readers }) => readers === "all" || readers.some((reader) => agents.includes(reader)))
    .map(readCard);
}
