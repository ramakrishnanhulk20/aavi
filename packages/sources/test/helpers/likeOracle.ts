// The tests' own reading of the candidate filter, kept apart from where.ts so no test leans on the code it checks.

// % is any run of characters, every other character is literal, and both ends are anchored.
export function likeMatches(pattern: string, text: string): boolean {
  const escape = (piece: string): string => piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`^${pattern.split('%').map(escape).join('[\\s\\S]*')}$`).test(text);
}

// Every LIKE literal of a filter, with its doubled quotes read back as single ones.
export function likeLiterals(where: string): string[] {
  return [...where.matchAll(/ LIKE '((?:[^']|'')*)'/g)].map((found) => (found[1] as string).replaceAll("''", "'"));
}

// The filter joins its LIKE literals with OR, so a text passes when any one of them matches.
export function filterMatches(where: string, text: string): boolean {
  const literals = likeLiterals(where);
  if (literals.length === 0) throw new Error('no LIKE literal in the filter');
  return literals.some((literal) => likeMatches(literal, text));
}

// The four places a whole word can sit in a text: alone, first, last, or in the middle.
// `lead` is the text before the street (the house number and a space), or empty for the split pattern.
// `word` is already escaped for a quoted literal.
export function wholeWordPatterns(lead: string, word: string): string[] {
  return [`${lead}${word}`, `${lead}${word} %`, `${lead}% ${word}`, `${lead}% ${word} %`];
}

export function wholeWordClause(column: string, lead: string, word: string): string {
  return `(${wholeWordPatterns(lead, word)
    .map((pattern) => `UPPER(${column}) LIKE '${pattern}'`)
    .join(' OR ')})`;
}
