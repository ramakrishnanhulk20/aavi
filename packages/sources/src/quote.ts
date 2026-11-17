// Letters, digits, space, apostrophe, hyphen, period and slash only. The list is
// short on purpose: LIKE wildcards (% _ [ ^), backslash, control characters and
// Unicode quotation marks are all refused instead of escaped, so none of them
// can change the meaning of a Feed filter. No `m` flag: without it `$` matches
// only at the true end of the text, so a trailing newline is refused.
const ALLOWED = /^[A-Za-z0-9 '.\-/]*$/;

// The only place in the package that makes a quoted literal. Returns null when
// the text holds a character outside the allowed set, and callers must treat
// null as "build no query". It never appends a wildcard: the where builder adds
// its own trailing % outside this function.
export function quoteLiteral(text: string): string | null {
  if (typeof text !== 'string' || !ALLOWED.test(text)) return null;
  return "'" + text.replaceAll("'", "''") + "'";
}
