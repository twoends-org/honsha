// What the tests of the checks' commands share: two commands, and what a run of some says.

import { runVerify } from "./run.ts";

export const PASSES = 'node -e "console.log(123456)"';
export const FAILS = 'node -e "console.log(654321); process.exit(3)"';

export function run(root: string, commands: string[], shell?: string) {
  const lines: string[] = [];
  return { ...runVerify(root, commands, (line) => lines.push(line), { shell }), lines };
}
