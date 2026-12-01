export interface LogLine {
  route: string;
  state: string;
  sourceKeys: readonly string[];
  elapsedMs: number;
}

// JSON.stringify already escapes quotes, backslashes and C0 controls. It leaves
// DEL, C1 controls and the Unicode line separators, which some log viewers
// treat as a line break, so those are escaped here too.
function escapeText(value: string): string {
  return JSON.stringify(value)
    .slice(1, -1)
    .replace(/[\u007f-\u009f\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);
}

export function formatLogLine(line: LogLine): string {
  const ms = Number.isFinite(line.elapsedMs) ? Math.max(0, Math.round(line.elapsedMs)) : 0;
  const keys = line.sourceKeys.map((k) => `"${escapeText(String(k))}"`).join(",");
  return `{"route":"${escapeText(String(line.route))}","state":"${escapeText(String(line.state))}","sourceKeys":[${keys}],"elapsedMs":${ms}}`;
}

export function writeLog(line: LogLine): void {
  console.log(formatLogLine(line));
}
