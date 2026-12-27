// The programs that the plugin uses and does not bring: what each is for, how it is installed, which version is too old.

import { spawnSync } from "./programs.ts";
export interface Tool {
  name: string;
  /** The command that prints its version. */
  version: string;
  /** What the plugin uses it for, as the end of "without it …". */
  without: string;
  install: Partial<Record<NodeJS.Platform, string>>;
  /**
   * A command for each package manager that the tool's own page names, the distribution's before Homebrew: the first
   * that the machine has is taken.
   */
  linux?: [manager: string, command: string][];
  page: string;
  /** Major and minor of the oldest version that has the commands the plugin runs, where an older one is about. */
  oldest?: [number, number];
}

export function isTooOld(version: string, [major, minor]: [number, number]): boolean {
  const [has = 0, hasMinor = 0] = version.split(".").map(Number);
  return has < major || (has === major && hasMinor < minor);
}

export const GIT: Tool = {
  name: "git",
  version: "git --version",
  without: "nothing of the plugin works",
  install: { win32: "winget install --id Git.Git --exact", darwin: "brew install git" },
  linux: [
    ["apt-get", "apt-get install git"],
    ["dnf", "dnf install git"],
    ["pacman", "pacman -S git"],
    ["zypper", "zypper install git"],
    ["apk", "apk add git"],
    ["brew", "brew install git"],
  ],
  page: "https://git-scm.com/downloads",
  // `--attr-source`, by which every diff and the scan for secrets pass over a repository's attributes, came with 2.41.
  oldest: [2, 41],
};

export function toolVersion(tool: Pick<Tool, "version">): string | null {
  const result = spawnSync(tool.version, { shell: true, encoding: "utf8" });
  if (result.status !== 0) return null;
  return /\d+\.\d+(?:\.\d+)?/.exec(result.stdout)?.[0] ?? result.stdout.trim().split(/\r?\n/)[0] ?? "";
}

function isOnPath(program: string): boolean {
  return spawnSync(program, ["--version"], { stdio: "ignore" }).error === undefined;
}

export function installHint(
  tool: Tool,
  platform: NodeJS.Platform = process.platform,
  has: (program: string) => boolean = isOnPath,
): string {
  const command = platform === "linux" ? tool.linux?.find(([manager]) => has(manager))?.[1] : tool.install[platform];
  return command === undefined ? `see ${tool.page}` : `\`${command}\``;
}
