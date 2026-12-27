// What `honsha init` and `honsha doctor` say alike of a git hook that the plugin did not put in its place.

import { hookTemplate, ownHookName } from "../../base/git-hooks.ts";
import { shownName, slashes } from "../../base/text.ts";

export const unmoved = (name: string): string =>
  `what stands under the name ${name} in the repository's hooks folder cannot be read or moved, or is no file, so ` +
  "the plugin cannot place its hook there whatever the person chooses";

export const UNPLACED = "the repository's hooks folder refuses a new file, so the plugin cannot place its hook there";

export const OLD_HELD =
  "the copy of it in the repository's hooks folder is not the plugin's text of today, and cannot be renewed: another " +
  "program holds it, or the folder refuses a new file. It stays as it is";

/**
 * `where` is the folder where git looks for the hooks, empty where `core.hooksPath` is. It may hold any character, so
 * it is shown as a name is.
 */
export function elsewhereWords(name: string, where: string): { folder: string; none: string; own: string } {
  const folder = `\`${shownName(where)}\` (\`core.hooksPath\`)`;
  const looks =
    where === ""
      ? "`core.hooksPath` is empty, so git looks for the hooks nowhere, and"
      : `git looks for the hooks in ${folder}, where the plugin writes nothing, and`;
  const t = slashes(hookTemplate(name));
  const runnable =
    "as a file that can be run (where git tracks it, `git update-index --chmod=+x`, with its path, has it so in every clone)";
  const unset = "where `git config --show-origin core.hooksPath` says that it is set, and the plugin places its own";
  return {
    folder,
    none: `${looks} no ${name} hook is there. The person ${
      where === ""
        ? `takes that key away ${unset}`
        : `copies \`${t}\` into that folder as \`${name}\`, ${runnable}; or, where that is no folder of hooks, takes the key away ${unset}`
    }`,
    own: `${looks} what is there as ${name} is not the plugin's text of today in a file that git runs, or cannot be read. The person copies \`${t}\` over it, ${runnable}, with a hook of their own renamed \`${ownHookName(name)}\`, which it runs after itself; or leaves theirs, where it runs the plugin's`,
  };
}
