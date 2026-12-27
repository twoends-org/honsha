// The written practice that the modules give as cards, for the sessions and for the packs of the reviewers.

import { readFileSync } from "node:fs";
import type { Card, Module } from "./module.ts";
import { modulesOn } from "./registry.ts";

export const cardsOf = (modules: Module[], use: Card["use"]): Card[] =>
  modules.flatMap(({ cards }) => cards ?? []).filter((card) => card.use === use);

export const readCard = ({ file }: Card): string => readFileSync(file, "utf8");

export function cardsFor(profile: Parameters<typeof modulesOn>[0], agents: string[]): string[] {
  const modules = modulesOn(profile);
  return [...cardsOf(modules, "start"), ...cardsOf(modules, "index"), ...cardsOf(modules, "card")]
    .filter(({ readers }) => readers === "all" || readers.some((reader) => agents.includes(reader)))
    .map(readCard);
}
