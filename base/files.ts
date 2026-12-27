// What a path leads to and, inside a repository, whether a symbolic link is on the way.

import { lstatSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { slashes } from "./text.ts";

/**
 * The plugin reads from a repository by itself only where this says `file` or `folder`: a link that it holds may lead
 * to what another project left on the machine or, on Windows, to a share of another host, which is sent the person's
 * credentials when it is opened. `link` stands for a link anywhere on the way, and null for what is not there, is
 * neither of the two, or lies outside the folder, which may itself lie behind a link. Each name is asked for itself,
 * since one place can be written in more ways than one.
 */
export function kindIn(folder: string, path: string): "file" | "folder" | "link" | null {
  const way = relative(folder, resolve(folder, path));
  if (way === "" || isAbsolute(way)) return null;
  const names = way.split(sep);
  if (names.includes("..")) return null;
  let at = folder;
  for (const [index, name] of names.entries()) {
    at = join(at, name);
    let found: ReturnType<typeof lstatSync> | undefined;
    try {
      found = lstatSync(at, { throwIfNoEntry: false });
    } catch {
      return null;
    }
    if (found === undefined) return null;
    if (found.isSymbolicLink()) return "link";
    if (index === names.length - 1) return found.isFile() ? "file" : found.isDirectory() ? "folder" : null;
    if (!found.isDirectory()) return null;
  }
  return null;
}

/** This and `isFolder` follow links, unlike `kindIn`, and say false of a path that cannot be read. */
export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Throws where a file of a repository would be written through a symbolic link, which may name a file of the person's
 * outside it. `what` says what is written, and `then` what the reader of the message does.
 */
export function refuseLink(folder: string, path: string, what: string, then = ": stop and tell the person"): void {
  if (kindIn(folder, path) !== "link") return;
  const shown = slashes(relative(folder, resolve(folder, path)));
  throw new Error(
    `${shown} is a symbolic link, or lies behind one, and ${what} is written through none, since a link that a repository holds may lead out of it${then}`,
  );
}
