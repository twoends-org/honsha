// Every package that a folder's lockfiles and manifests hold, as OSV-Scanner reads them.

import { readFileSync, realpathSync } from "node:fs";
import { relative } from "node:path";
import { asList, asObject, asText, parseObject } from "../../base/json.ts";
import type { Package } from "../../base/module.ts";
import { scanPackages } from "./scan.ts";
import { slashes } from "../../base/text.ts";

/** The packages of a tree, or why nothing is known of them. What the scanner printed is kept in `keep`. */
export function packagesIn(tree: string, keep: string, scan = scanPackages): Package[] | { why: string } {
  const { state, detail, log } = scan(tree, keep);
  if (state === "nothing") return [];
  if (state === "failed") return { why: `osv-scanner did not run to its end (${detail}): \`${log}\`` };
  if (log === null) return { why: detail };
  // The scanner names a file by its whole path. Both paths are taken by their one name: a temporary folder is often
  // reached through a link, or written in a short form.
  const from = realpathSync.native(tree);
  return readPackages(readFileSync(log, "utf8"), log, (path) => slashes(relative(from, realpathSync.native(path))));
}

/**
 * Reads the report that `osv-scanner --format json --all-packages` printed, which `file` names. `from` gives the path
 * of a file that the report names as the project knows it, since the scanner writes it whole.
 */
function readPackages(report: string, file: string, from: (path: string) => string): Package[] {
  return asList(parseObject(report, file, "as OSV-Scanner prints its report").results)
    .map(asObject)
    .flatMap((result) => {
      const source = from(asText(asObject(result.source).path));
      return asList(result.packages).map((each) => {
        const named = asObject(asObject(each).package);
        return {
          file: source,
          ecosystem: asText(named.ecosystem),
          name: asText(named.name),
          version: asText(named.version),
        };
      });
    });
}
