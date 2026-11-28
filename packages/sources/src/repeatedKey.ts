// No imports on purpose: scripts/gen-registry.ts runs this file directly under
// Node before anything is built, so it cannot reach any other source file.

interface Frame {
  isObject: boolean;
  // Path of this object or list, in the dot and bracket form SpecError uses.
  path: string;
  keys: Set<string>;
  expectKey: boolean;
  currentKey: string;
  index: number;
}

function joinKey(path: string, key: string): string {
  return path === '' ? key : `${path}.${key}`;
}

const SIMPLE_ESCAPES: Readonly<Record<string, string>> = {
  '"': '"',
  '\\': '\\',
  '/': '/',
  b: '\b',
  f: '\f',
  n: '\n',
  r: '\r',
  t: '\t',
};

// Reads the string whose opening quote is at `start`. Returns the decoded value and
// the index after the closing quote. A \uXXXX pair of surrogates decodes to one
// character because each half is appended as its own UTF-16 unit.
function readString(text: string, start: number): { value: string; next: number } {
  let value = '';
  let i = start + 1;
  while (i < text.length) {
    const c = text[i] as string;
    if (c === '"') return { value, next: i + 1 };
    if (c !== '\\') {
      value += c;
      i += 1;
      continue;
    }
    const escape = text[i + 1] as string;
    if (escape === 'u') {
      value += String.fromCharCode(Number.parseInt(text.slice(i + 2, i + 6), 16));
      i += 6;
    } else {
      value += SIMPLE_ESCAPES[escape] ?? escape;
      i += 2;
    }
  }
  return { value, next: i };
}

// The path of the first key that an object repeats, at any depth, or undefined.
// Keys are compared by decoded value, so "P\u0042" and "PB" are the same key.
// The text must already be valid JSON: the caller parses it first, so this scan
// never has to judge syntax. JSON.parse keeps the last of two equal keys, which
// is why the check has to read the text and not the parsed value.
export function findRepeatedKey(text: string): string | undefined {
  const stack: Frame[] = [];

  const childPath = (): string => {
    const top = stack[stack.length - 1];
    if (top === undefined) return '';
    return top.isObject ? joinKey(top.path, top.currentKey) : `${top.path}[${top.index}]`;
  };

  let i = 0;
  while (i < text.length) {
    const c = text[i] as string;
    if (c === '{' || c === '[') {
      stack.push({
        isObject: c === '{',
        path: childPath(),
        keys: new Set(),
        expectKey: c === '{',
        currentKey: '',
        index: 0,
      });
      i += 1;
    } else if (c === '}' || c === ']') {
      stack.pop();
      i += 1;
    } else if (c === ',') {
      const top = stack[stack.length - 1];
      if (top !== undefined) {
        if (top.isObject) top.expectKey = true;
        else top.index += 1;
      }
      i += 1;
    } else if (c === ':') {
      const top = stack[stack.length - 1];
      if (top !== undefined) top.expectKey = false;
      i += 1;
    } else if (c === '"') {
      const { value, next } = readString(text, i);
      const top = stack[stack.length - 1];
      if (top !== undefined && top.isObject && top.expectKey) {
        if (top.keys.has(value)) return joinKey(top.path, value);
        top.keys.add(value);
        top.currentKey = value;
      }
      i = next;
    } else {
      i += 1;
    }
  }
  return undefined;
}
