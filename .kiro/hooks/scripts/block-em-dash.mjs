import { readFileSync } from "node:fs";

// Built from its code point so this source file never contains the character itself.
const EM_DASH = String.fromCodePoint(0x2014);

function containsEmDash(value) {
  if (typeof value === "string") return value.includes(EM_DASH);
  if (Array.isArray(value)) return value.some(containsEmDash);
  if (value && typeof value === "object") {
    return Object.values(value).some(containsEmDash);
  }
  return false;
}

let event;
try {
  event = JSON.parse(readFileSync(0, "utf8"));
} catch {
  process.exit(0);
}

if (containsEmDash(event?.tool_input)) {
  process.stderr.write(
    "Blocked: the content contains an em-dash (U+2014). Rewrite the sentence without it and try again.\n"
  );
  process.exit(2);
}
process.exit(0);
