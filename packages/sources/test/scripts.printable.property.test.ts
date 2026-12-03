// Does not cover live servers, the compiled scripts, the lookup and sample commands, or the text of the
// fixed words a command prints (only text that came from a city or from Census is checked).
// The Census reply is stubbed with a bidirectional control character (U+202E) in a matched line or a city value.
// The oracle for "printable" is a character-range scan written in this file, never the printable() under test.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import fc from 'fast-check';
import { main as accuracyMain } from '../scripts/accuracy.js';
import { printableLine } from '../scripts/agent-scope.js';
import { BUILDINGS, buildingAddress } from '../scripts/buildings.js';
import type { Building } from '../scripts/buildings.js';
import { main as censusMain } from '../scripts/census.js';
import { main as crosscheckMain } from '../scripts/crosscheck.js';
import { main as gateMain, type Registry } from '../scripts/gate.js';
import { lookupWithConfirm, runBlock } from '../scripts/prove.js';
import { UNREADABLE } from '../src/address.js';
import { assertValidSpec } from '../src/spec.js';
import { detroitSpec } from '../src/specs.js';
import type { SourceSpec } from '../src/types.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { liveSpec, withFieldList } from './helpers/fieldListStub.js';
import { RUNS_HEAVY } from './helpers/propertyConfig.js';

const BIDI = '\u202e';
// Kept apart from the street word so no line of this file has the shape of an address.
const ONE = '1';

// The real lookup runs unless a test sets an answer. The answer stands in for a Census match, so its matched line is ours to choose.
const stub = vi.hoisted(() => ({ answer: undefined as unknown }));
vi.mock('../src/index.js', async (importOriginal) => {
  const real = await importOriginal<typeof import('../src/index.js')>();
  return {
    ...real,
    lookup: (...args: Parameters<typeof real.lookup>) =>
      stub.answer === undefined ? real.lookup(...args) : Promise.resolve(stub.answer as Awaited<ReturnType<typeof real.lookup>>),
  };
});

function answerWith(matchedAddress: string, partRaw: unknown = null) {
  return {
    state: 'answer',
    sourceName: 'Fixture Water',
    matchedAddress,
    class: 'unknown',
    base: 'unknown',
    recordCount: 1,
    asOf: 'date not published',
    wholeLine: 'not-published',
    utilitySide: { parts: [{ field: 'U', role: 'raise-only', raw: partRaw, class: 'unknown' }] },
    homeSide: 'not-published',
  };
}

// Tab joins the cells of a line, so it is the one control character a printed line may hold.
function firstBadChar(line: string): string | undefined {
  for (const ch of line) {
    const code = ch.codePointAt(0) as number;
    if (code === 0x09 || (code >= 0x20 && code <= 0x7e)) continue;
    return `U+${code.toString(16).toUpperCase().padStart(4, '0')}`;
  }
  return undefined;
}

function expectAscii(lines: readonly string[]): void {
  for (const line of lines) expect(firstBadChar(line), `line: ${JSON.stringify(line)}`).toBeUndefined();
}

function fakeIo() {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) }, out, err };
}

const noRoute = () => createFakeFetch(() => ({ fault: 'server-error' }));

function normalized(address: string): string {
  return address.toLowerCase().replace(/,/g, '').replace(/\s+/g, ' ').trim();
}

function detroitBuilding(): Building {
  return BUILDINGS.detroit as Building;
}

// The first typed line gets the one choice. The typed-back line gets no match, so the lookup ends there.
function geocodeChoice(building: Building, choice: string) {
  const typed = normalized(buildingAddress(building));
  return createFakeFetch((url) => {
    if (url.hostname !== 'geocoding.geo.census.gov') return undefined;
    const input = normalized(url.searchParams.get('address') ?? '');
    const matches = input === typed ? [{ matchedAddress: choice, addressComponents: { zip: '00000' } }] : [];
    return { json: { result: { addressMatches: matches } } };
  });
}

describe('prove prints Census text escaped', () => {
  it('prints the matched line of an answer with a bidirectional character as escaped text', async () => {
    stub.answer = answerWith(`${ONE} MAIN${BIDI} ST, DETROIT, MI, 48201`);
    try {
      const { io, out } = fakeIo();
      await runBlock('detroit', detroitSpec, io, { fetch: noRoute().fetch });
      const line = out.find((l) => l.startsWith('matched address\t'));
      expect(line).toBeDefined();
      expect(line).toContain('\\u202e');
      expect(firstBadChar(line as string)).toBeUndefined();
    } finally {
      stub.answer = undefined;
    }
  });

  it('prints the confirmed line with a bidirectional character as escaped text', async () => {
    const building = detroitBuilding();
    const choice = `${building.number} ${building.word}${BIDI} ST, ${building.tail}`;
    const fake = geocodeChoice(building, choice);
    const out: string[] = [];
    await lookupWithConfirm(detroitSpec, building, { fetch: fake.fetch }, (l) => out.push(l));

    expect(out).toHaveLength(1);
    expect(out[0]?.startsWith('confirmed: ')).toBe(true);
    expect(out[0]).toContain('\\u202e');
    expect(firstBadChar(out[0] as string)).toBeUndefined();
  });

  it('prints no character outside printable ASCII for any matched line, confirmed line or part value', async () => {
    const outside = fc.string({ unit: 'binary', maxLength: 40 });
    await fc.assert(
      fc.asyncProperty(outside, outside, async (matched, partRaw) => {
        stub.answer = answerWith(matched, partRaw);
        try {
          const { io, out } = fakeIo();
          await runBlock('detroit', detroitSpec, io, { fetch: noRoute().fetch });
          expect(out.some((l) => l.startsWith('matched address\t'))).toBe(true);
          expectAscii(out);
        } finally {
          stub.answer = undefined;
        }

        const building = detroitBuilding();
        const choice = `${building.number} ${building.word}${matched}`;
        const confirmed: string[] = [];
        await lookupWithConfirm(detroitSpec, building, { fetch: geocodeChoice(building, choice).fetch }, (l) => confirmed.push(l));
        expect(confirmed).toHaveLength(1);
        expectAscii(confirmed);
      }),
      { numRuns: RUNS_HEAVY },
    );
  });
});

describe('the other commands print outside text escaped', () => {
  it('crosscheck prints a group value with a bidirectional character as escaped text', async () => {
    const whole = detroitSpec.wholeLine?.field ?? '';
    const utility = detroitSpec.utilitySide?.raiseOnly?.[0]?.field ?? '';
    const home = detroitSpec.homeSide?.raiseOnly?.[0]?.field ?? '';
    const fake = createFakeFetch(() => ({
      json: { features: [{ attributes: { [whole]: `Lead${BIDI}`, [utility]: `PB${BIDI}`, [home]: 'COP', n: 3 } }] },
    }));
    const { io, out, err } = fakeIo();
    await crosscheckMain([], io, { fetch: fake.fetch });

    expect(out.some((l) => l.startsWith('group\t') && l.includes('\\u202e'))).toBe(true);
    expectAscii([...out, ...err]);
  });

  it('census prints a city value with a bidirectional character as escaped text', async () => {
    const field = detroitSpec.wholeLine?.field ?? '';
    const fake = createFakeFetch(() => ({
      json: { features: [{ attributes: { [field]: `Lead${BIDI}`, n: 3 } }, { attributes: { [field]: 'Lead', n: 2 } }], count: 5 },
    }));
    const { io, out, err } = fakeIo();
    await censusMain([], io, { fetch: fake.fetch });

    expect(out.join('\n')).toContain('\\u202e');
    expectAscii([...out, ...err]);
  });

  it('gate prints a value line with a bidirectional character as escaped text', async () => {
    const raw = {
      key: 'zzprintable',
      name: 'Fixture Water Department',
      order: 1,
      testBuilding: { number: '1', typedStreet: 'Main St', word: 'MAIN', tail: 'Testville, TS 00001' },
      fieldsHash: '0'.repeat(64),
      publisherPage: 'https://gate-fixture.example/lead',
      dialect: 'arcgis',
      endpoint: 'https://gate-fixture.example/arcgis/rest/services/Lines/FeatureServer/0',
      locality: { city: 'Fixtureville', state: 'MI', stateFips: '26', placeGeoids: ['2622000'] },
      addressField: 'ADDR',
      addressPattern: 'prefix',
      asOf: { kind: 'none' },
      wholeLine: { field: 'W', classMap: { Lead: 'lead', 'Non-Lead': 'non-lead', Unknown: 'unknown' } },
      utilitySide: { raiseOnly: [{ field: 'U', classMap: { PB: 'lead', COP: 'non-lead' } }] },
      homeSide: { raiseOnly: [{ field: 'H', classMap: { PB: 'lead', COP: 'non-lead' } }] },
    } as unknown as SourceSpec;
    const spec = liveSpec(raw);
    assertValidSpec(spec);
    const registry: Registry = { specFor: (key) => (key === spec.key ? spec : undefined) };
    const fake = createFakeFetch(
      withFieldList(spec, (url) =>
        url.searchParams.has('returnCountOnly')
          ? { json: { count: 4 } }
          : { json: { features: [{ attributes: { W: `Lead${BIDI}`, U: 'COP', H: 'COP', n: 4 } }] } },
      ),
    );
    const { io, out, err } = fakeIo();
    await gateMain([spec.key], io, { fetch: fake.fetch }, async () => registry);

    expect(out.some((l) => l.startsWith('value\t') && l.includes('\\u202e'))).toBe(true);
    expectAscii([...out, ...err]);
  });

  it('accuracy prints no character outside printable ASCII when every city reply holds one', async () => {
    const fake = createFakeFetch((url) => {
      if (url.hostname === 'geocoding.geo.census.gov') {
        return { json: { result: { addressMatches: [{ matchedAddress: `${ONE} MAIN${BIDI} ST, DETROIT, MI, 48201`, addressComponents: { zip: '48201' } }] } } };
      }
      if (url.searchParams.has('returnCountOnly')) return { json: { count: 1 } };
      const field = detroitSpec.wholeLine?.field ?? 'FEDERALCLASSIFICATION';
      return { json: { features: [{ attributes: { OBJECTID: 1, [detroitSpec.addressField]: `${ONE} MAIN${BIDI} ST`, [field]: `Lead${BIDI}` } }] } };
    });
    const { io, out, err } = fakeIo();
    await accuracyMain(['detroit', '1'], io, { fetch: fake.fetch });

    expect(out.length + err.length).toBeGreaterThan(0);
    expectAscii([...out, ...err]);
  });
});

const PRINTABLE_FILE = fileURLToPath(new URL('../scripts/printable.ts', import.meta.url));

interface PrintableModule {
  printable: (raw: unknown) => string;
  suffixText: (reading: string | null | typeof UNREADABLE) => string;
}

// A variable path keeps the missing file from stopping the whole test file at load time.
async function loadPrintable(): Promise<PrintableModule> {
  return (await import(/* @vite-ignore */ PRINTABLE_FILE)) as PrintableModule;
}

describe('the one printable() and the suffix reading text', () => {
  it('escapes a known example the way JSON text with \\u escapes reads', async () => {
    const { printable } = await loadPrintable();
    expect(printable(`a${BIDI}b`)).toBe('"a\\u202eb"');
    expect(printable(null)).toBe('null');
  });

  it('prints any outside text as printable ASCII only', async () => {
    const { printable } = await loadPrintable();
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 60 }), (text) => {
        expect(firstBadChar(printable(text))).toBeUndefined();
        expect(printable(text)).not.toContain('\t');
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('turns a suffix reading into text: none, the escaped string, or the word unreadable', async () => {
    const { suffixText } = await loadPrintable();
    expect(suffixText(null)).toBe('none');
    expect(suffixText(UNREADABLE)).toBe('unreadable');
    expect(suffixText(`A${BIDI}`)).toBe('"A\\u202e"');
    fc.assert(
      fc.property(fc.string({ unit: 'binary', maxLength: 30 }), (text) => {
        expect(firstBadChar(suffixText(text))).toBeUndefined();
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('writes an unreadable suffix reading to JSON as the word unreadable and never as a symbol', async () => {
    const { suffixText } = await loadPrintable();
    expect(JSON.stringify({ suffix: suffixText(UNREADABLE) })).toBe('{"suffix":"unreadable"}');
    expect(String(suffixText(UNREADABLE))).not.toContain('Symbol');
  });
});

describe('one printable() for every command (C8)', () => {
  const dir = new URL('../scripts/', import.meta.url);
  const files = readdirSync(dir).filter((name) => name.endsWith('.ts'));

  it('is defined in printable.ts and in no other script', () => {
    expect(files).toContain('printable.ts');
    for (const name of files) {
      if (name === 'printable.ts' || name === 'agent-scope.ts') continue;
      const text = readFileSync(new URL(name, dir), 'utf8');
      expect(text, name).not.toMatch(/function\s+(printable|asciiOnly)\s*\(/);
    }
  });

  it.each(['prove.ts', 'crosscheck.ts', 'gate.ts', 'accuracy.ts', 'census.ts'])('%s imports it', (name) => {
    expect(readFileSync(new URL(name, dir), 'utf8')).toMatch(/from '\.\/printable\.js'/);
  });

  it('keeps agent-scope printableLine escaping non-ASCII the same way', () => {
    expect(printableLine(`a${BIDI}b`)).toBe('"a\\u202eb"');
    expect(printableLine('\u00e9')).toBe('"\\u00e9"');
  });
});
