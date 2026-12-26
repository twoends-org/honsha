// The program by which the plugin asks GitHub.

import type { Tool } from "../../base/tools.ts";

/** GitHub's own tool. */
export const GH: Tool = {
  name: "gh",
  version: "gh --version",
  without: "nothing here says what GitHub protects and who can read a repository there",
  install: { win32: "winget install --id GitHub.cli --exact", darwin: "brew install gh" },
  // A distribution's package manager needs GitHub's repository added first, in several lines: the page gives them.
  linux: [["brew", "brew install gh"]],
  page: "https://cli.github.com",
};
