const COLOR_LINE = /--color-([a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g

// Only the @theme block counts. The `--color-*: initial` reset line has no hex, so it never matches.
export function readTokens(css: string): { name: string; hex: string }[] {
  const start = css.indexOf('@theme')
  if (start === -1) return []
  const open = css.indexOf('{', start)
  if (open === -1) return []
  let depth = 0
  let close = css.length
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === '{') depth += 1
    if (css[i] === '}') {
      depth -= 1
      if (depth === 0) {
        close = i
        break
      }
    }
  }
  return [...css.slice(open + 1, close).matchAll(COLOR_LINE)].map((m) => ({
    name: m[1] as string,
    hex: m[2] as string,
  }))
}
