// A reviewer's or an assessor's answer, read: its findings by severity, and what it says was there before.

const SEVERITIES = ["critical", "high", "medium", "low"] as const;

export type Severity = (typeof SEVERITIES)[number];

/**
 * A reviewer's answer as it is kept: with Unix line ends, and without the code fence that a reviewer sometimes puts
 * around the whole of it, since the form that it is given is shown in one.
 */
export function reportText(answer: string): string {
  const lines = answer.replaceAll("\r\n", "\n").trim().split("\n");
  const fenced = lines.length > 2 && /^```\w*$/.test(lines[0]?.trim() ?? "") && lines.at(-1)?.trim() === "```";
  return `${(fenced ? lines.slice(1, -1) : lines).join("\n").trim()}\n`;
}

export interface Report {
  verdict: "pass" | "fail";
  /** The commit that the report says it read, as the reviewer wrote it. */
  commit: string;
  findings: Record<Severity, number>;
  /** Whether it names a critical or high hole that was there before the change. */
  graveBefore: boolean;
  /**
   * What the report names that fails a change while its first line says `pass`, a finding or a criterion that is not
   * met: that counts, and the verdict is `fail`. Null where nothing does.
   */
  overruled: "finding" | "criterion" | null;
}

export interface Counted extends Pick<Report, "findings" | "graveBefore"> {
  /** Whether a finding of medium severity or more is of the change itself, which fails it whatever the first line says. */
  failing: boolean;
}

/**
 * Counts the findings of a report by severity: a finding is a numbered line that opens with its severity in brackets,
 * in bold or not.
 */
export function countFindings(text: string): Counted {
  const counted: Counted = {
    findings: { critical: 0, high: 0, medium: 0, low: 0 },
    graveBefore: false,
    failing: false,
  };
  for (const [, found = "", before] of text.matchAll(
    /^\s*\d+\.\s*\**\[(critical|high|medium|low)(\s*,\s*pre-existing)?\]/gim,
  )) {
    const severity = SEVERITIES.find((each) => each === found.toLowerCase());
    if (severity === undefined) continue;
    counted.findings[severity] += 1;
    if (before === undefined && severity !== "low") counted.failing = true;
    if (before !== undefined && (severity === "critical" || severity === "high")) counted.graveBefore = true;
  }
  return counted;
}

export function findingsLine(findings: Record<Severity, number>): string {
  const parts = SEVERITIES.filter((severity) => findings[severity] > 0).map(
    (severity) => `${findings[severity]} ${severity}`,
  );
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}
