import { UNREADABLE } from '../src/address.js';
import type { SuffixReading } from '../src/address.js';

// A city or Census value can hold bidirectional controls or line breaks. Everything outside printable ASCII is
// escaped so one value stays on one terminal line and cannot rewrite what the owner reads (C49).
export function asciiOnly(text: string): string {
  return text.replace(/[^\u0020-\u007e]/g, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

export function printable(raw: unknown): string {
  return asciiOnly(JSON.stringify(raw));
}

// Indented JSON is returned as separate lines, each escaped on its own, because the breaks between lines are ours.
export function printableJson(value: unknown): string[] {
  return JSON.stringify(value, null, 2).split('\n').map(asciiOnly);
}

// A suffix reading is never printed or written as is: the reader's unreadable symbol would not survive JSON.
export function suffixText(reading: SuffixReading): string {
  if (reading === null) return 'none';
  if (reading === UNREADABLE) return 'unreadable';
  return printable(reading);
}
