// What a path inside a repository leads to, asked with no symbolic link of the repository followed.

import { lstatSync, statSync } from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { slashes } from "./text.ts";

/**
 * What a path is inside a folder, asked of each name on the way down from the folder, with no symbolic link followed:
 * a file or a folder that no link leads to, `link` where the path or a name on its way is one, and null where it is
 * not there, is neither a file nor a folder, or lies outside the folder. What the plugin reads of a repository by
 * itself, it reads only where this says `file` or `folder`: a link that a repository holds may lead out of it, to
 * what another project left on the machine or, on Windows, to a share of another host, which is sent the person's
 * credentials when it is opened. Each name is asked for itself, since the whole path of a place can be written in more
 * ways than one. The folder is the person's to place, behind a link or not, and is not asked.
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

/** Whether a path is a file that is there, or a link to one: a folder of that name is not. */
export function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

/** Whether a path is a folder that is there, which a file, and a path that cannot be read, are not. */
export function isFolder(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/**
 * Stops before a file of a repository is written where the file, or a name on the way to it, is a symbolic link: what
 * the plugin writes in a repository by itself it writes through none, as it reads through none, since the link may
 * name a file of the person's outside it. `what` says what is written, and `then` what its reader does.
 */
export function refuseLink(folder: string, path: string, what: string, then = ": stop and tell the person"): void {
  if (kindIn(folder, path) !== "link") return;
  const shown = slashes(relative(folder, resolve(folder, path)));
  throw new Error(
    `${shown} is a symbolic link, or lies behind one, and ${what} is written through none, since a link that a repository holds may lead out of it${then}`,
  );
}
