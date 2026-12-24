// `honsha topics`: the plugin's written practice, on request. Alone it prints the index of when to consider what;
// with a card's name it prints the card. The plugin's folder changes with every version, so a session asks this
// command and never reads the files by their path.

import { cardsOf, readCard } from "../../base/cards.ts";
import type { Card, Module } from "../../base/module.ts";
import { findProjectRoot } from "../../base/paths.ts";
import { type Log, type Project, projectAt } from "../../base/project.ts";
import { allModules, modulesOn } from "../../base/registry.ts";

/** The cards that a session asks for by their name. */
const onRequest = (modules: Module[]): Card[] => cardsOf(modules, "card");

/** The line of the start context that says that there are cards, or none where no module that is on has one. */
export function topicsLine({ profile }: Project): string[] {
  const on = modulesOn(profile);
  const cards = onRequest(on).map(({ name }) => name);
  if (cards.length === 0) return [];
  const says = cardsOf(on, "index").length === 0 ? "prints" : "says when to consider what, and prints";
  return [`\`honsha topics\` ${says} a card: ${cards.join(", ")}.`];
}

export function topics(folder: string, name: string | undefined, log: Log): void {
  const modules = findProjectRoot(folder) === null ? allModules() : modulesOn(projectAt(folder).profile);
  const cards = onRequest(modules);
  const names = cards.map((card) => card.name).join(", ");
  if (cards.length === 0) throw new Error("no module that has a card is on in this project");
  if (name !== undefined) {
    const card = cards.find((each) => each.name === name);
    if (card === undefined) throw new Error(`"${name}" is no card: the cards are ${names}`);
    return log(readCard(card).trimEnd());
  }
  log(`Cards: ${names}. \`honsha topics <card>\` prints one.`);
  for (const index of cardsOf(modules, "index")) {
    log("");
    log(readCard(index).trimEnd());
  }
}
