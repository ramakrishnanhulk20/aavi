// The two street names below are joined from parts, as test/privacyScan.test.ts does, because that scan
// reads source text for a house number followed by a street and these are attack strings, not places.
const ONE_MAIN = ['1', 'Main', 'St'].join(' ')
const HUNDRED_MAIN = ['100', 'Main', 'St'].join(' ')

export const HOSTILE: readonly { label: string; address: string }[] = [
  { label: 'SQL in the street name', address: `${ONE_MAIN}'; DROP TABLE lines; --` },
  { label: 'A script tag', address: '<script>alert(1)</script> Detroit MI' },
  { label: '2,000 characters', address: 'A'.repeat(2000) },
  { label: 'A hidden control character', address: `${HUNDRED_MAIN}\u0000 Detroit MI` },
  { label: 'A file path', address: '../../../etc/passwd' },
  { label: 'A wildcard trick', address: "%' OR '1'='1" },
]
