// Letters, digits, space, apostrophe, hyphen, period and slash only. The list is
// short on purpose: LIKE wildcards (% _ [ ^), backslash, control characters and
// Unicode quotation marks are all refused instead of escaped, so none of them
// can change the meaning of a Feed filter. No `m` flag: without it `$` matches
// only at the true end of the text, so a trailing newline is refused.
const ALLOWED = /^[A-Za-z0-9 '.\-/]*$/;

// A Socrata row id is three groups of four lower-case letters or digits, joined by
// hyphens, dots, underscores or tildes. Nothing else is accepted, so the id needs no escaping.
const ROW_ID = /^row-[a-z0-9]{4}(?:[-._~][a-z0-9]{4}){2}$/;

// The second place a quoted value is made, kept here so no other file builds one. The row
// id comes from a city server, so it is checked as strictly as visitor text. Null means
// "make no request".
export function quoteRowId(text: string): string | null {
  if (typeof text !== 'string' || !ROW_ID.test(text)) return null;
  return "'" + text + "'";
}

// The only place in the package that makes a quoted literal from visitor text. Returns null when
// the text holds a character outside the allowed set, and callers must treat
// null as "build no query". It never appends a wildcard: the where builder adds
// its own trailing % outside this function.
export function quoteLiteral(text: string): string | null {
  if (typeof text !== 'string' || !ALLOWED.test(text)) return null;
  return "'" + text.replaceAll("'", "''") + "'";
}
