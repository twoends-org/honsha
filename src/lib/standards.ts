// The standards files: standards/core.md, standards/areas/<area>.md, standards/stacks/<stack>.md and
// standards/hosts/<host>.md.
//
// Format: Markdown. The last section is `## Sources`, a list of `- <url>` items (an optional note may follow
// the URL after a space). Everything before it is the body, which is what sessions and reviewers receive
// and what the size budgets measure. `discover` watches the sources.
import { readFileSync } from "node:fs";
import { kitPath } from "./paths.ts";

export interface Standard {
  body: string;
  sources: string[];
}

export type StandardKind = "core" | "area" | "stack" | "host";

const SOURCES_HEADING = /^## Sources[ \t]*$/m;
const NAME = /^[a-z][a-z0-9-]*$/;
const FOLDER = { area: "areas", stack: "stacks", host: "hosts" } as const;
const HOSTS: Partial<Record<NodeJS.Platform, string>> = { win32: "windows", linux: "linux", darwin: "macos" };

export function parseStandard(text: string): Standard {
  const normalized = text.replace(/\r\n/g, "\n");
  const heading = SOURCES_HEADING.exec(normalized);
  if (!heading) return { body: normalized.trim(), sources: [] };
  const tail = normalized.slice(heading.index + heading[0].length);
  if (/^#{1,2} /m.test(tail)) throw new Error("## Sources must be the last section");
  const sources = tail
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.startsWith("- "))
    .map((line) => line.slice(2).trim().split(/\s+/)[0] ?? "");
  return { body: normalized.slice(0, heading.index).trim(), sources };
}

export function standardPath(kind: StandardKind, name?: string): string {
  if (kind === "core") return kitPath("standards", "core.md");
  if (name === undefined || !NAME.test(name)) throw new Error(`invalid ${kind} name: ${String(name)}`);
  return kitPath("standards", FOLDER[kind], `${name}.md`);
}

export function readStandard(kind: StandardKind, name?: string): Standard {
  return parseStandard(readFileSync(standardPath(kind, name), "utf8"));
}

/** The name of the host standard for an operating system, or undefined when the kit has none for it. */
export function hostPlatform(platform: NodeJS.Platform = process.platform): string | undefined {
  return HOSTS[platform];
}
