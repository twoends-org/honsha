// Which project a path belongs to. A project is a git repository with honsha.json at its root.
import { existsSync, realpathSync } from "node:fs";
import path from "node:path";
import { failure, runSync } from "../../lib/exec.ts";
import { toPosix } from "../../lib/paths.ts";
import { PROJECT_FILE } from "../../lib/project.ts";

/**
 * The root of the project holding `dir`, or undefined when `dir` is in no repository or the repository has no
 * honsha.json. Only git's own "not a git repository (or any parent…)" means no repository: any other failure (a
 * repository git refuses or cannot read) cannot decide, so it throws.
 */
export function projectRoot(dir: string): string | undefined {
  // In English whatever the host's language, so that git's message can be recognised.
  const result = runSync("git", ["rev-parse", "--show-toplevel"], { cwd: dir, env: { ...process.env, LC_ALL: "C" } });
  if (result.code !== 0 && /^fatal: not a git repository \(or any /m.test(result.stderr)) return undefined;
  if (result.code !== 0) throw failure(`git rev-parse in ${dir}`, result);
  const root = realpathSync.native(result.stdout.trim());
  return existsSync(path.join(root, PROJECT_FILE)) ? root : undefined;
}

/** The project holding a file and the file's POSIX path in it. The file and its folders need not exist yet. */
export function locate(file: string): { root: string; file: string } | undefined {
  let dir = path.dirname(file);
  const rest = [path.basename(file)];
  while (!existsSync(dir)) {
    const parent = path.dirname(dir);
    if (parent === dir) return undefined;
    rest.unshift(path.basename(dir));
    dir = parent;
  }
  const root = projectRoot(dir);
  if (root === undefined) return undefined;
  // Real paths on both sides: a short name (C:\Users\ABCDEF~1) or a link would make the file look outside.
  const relative = path.relative(root, path.join(realpathSync.native(dir), ...rest));
  if (relative === "" || relative.startsWith("..") || path.isAbsolute(relative)) return undefined;
  return { root, file: toPosix(relative) };
}
