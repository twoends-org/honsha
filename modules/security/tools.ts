// The scanners: gitleaks for the secrets, OSV-Scanner for the dependencies.

import type { Tool } from "../../base/tools.ts";

export const GITLEAKS: Tool = {
  name: "gitleaks",
  version: "gitleaks version",
  without: "no scan reads the repository's history for secrets",
  install: { win32: "winget install --id Gitleaks.Gitleaks --exact", darwin: "brew install gitleaks" },
  linux: [["brew", "brew install gitleaks"]],
  page: "https://github.com/gitleaks/gitleaks/releases",
  // The entry `[[allowlists]]` of its configuration, by which a value is let through, came with 8.25.
  oldest: [8, 25],
};

/**
 * OSV-Scanner, which reads the lockfiles and manifests of most ecosystems against the OSV database: one scanner for
 * the dependencies of a project in any language. It asks api.osv.dev, and so sends it the names and versions of the
 * project's dependencies.
 */
export const OSV: Tool = {
  name: "osv-scanner",
  version: "osv-scanner --version",
  without: "no scan reads the project's dependencies for known vulnerabilities",
  install: { win32: "winget install --id Google.OSVScanner --exact", darwin: "brew install osv-scanner" },
  linux: [
    ["pacman", "pacman -S osv-scanner"],
    ["apk", "apk add osv-scanner"],
    ["brew", "brew install osv-scanner"],
  ],
  page: "https://google.github.io/osv-scanner/installation/",
  // `scan source` came with 2.0.
  oldest: [2, 0],
};
