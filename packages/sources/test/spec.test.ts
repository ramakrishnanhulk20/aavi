// Does not cover network behaviour on a valid spec or how lookup uses one beyond refusing a bad one.
// Does not cover how the classifier reads the Detroit maps.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import { census, lookup } from '../src/index.js';
import { SpecError, assertValidSpec, detroitSpec, parseSpec } from '../src/spec.js';
import type { SourceSpec } from '../src/types.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';
import { createFakeFetch } from './helpers/fakeFetch.js';
import { CLASSES } from './helpers/generators.js';
import { RUNS } from './helpers/propertyConfig.js';

type Obj = Record<string, unknown>;

const detroitText = readFileSync(join(PACKAGE_FOLDER, 'sources', 'detroit.json'), 'utf8');

function mutated(change: (obj: Obj) => void): string {
  const obj = JSON.parse(detroitText) as Obj;
  change(obj);
  return JSON.stringify(obj);
}

function rejection(text: string): SpecError {
  try {
    parseSpec(text);
  } catch (error) {
    expect(error).toBeInstanceOf(SpecError);
    return error as SpecError;
  }
  throw new Error('parseSpec accepted a spec it should reject');
}

/** A fresh Detroit spec object with one change applied, checked by assertValidSpec itself. */
function detroitWith(change: (spec: Obj) => void): Obj {
  const spec = JSON.parse(detroitText) as Obj;
  change(spec);
  return spec;
}

function thrownBy(spec: unknown): SpecError {
  try {
    assertValidSpec(spec);
  } catch (error) {
    expect(error).toBeInstanceOf(SpecError);
    return error as SpecError;
  }
  throw new Error('assertValidSpec accepted a spec it should reject');
}

function expectAccepted(spec: unknown): void {
  expect(() => assertValidSpec(spec)).not.toThrow();
}

const part = (spec: Obj, name: string): Obj => spec[name] as Obj;

const SIDE_MAP = {
  PB: 'lead',
  GI: 'galvanized-requiring-replacement',
  COP: 'non-lead',
  Copper: 'non-lead',
  CI: 'non-lead',
  DI: 'non-lead',
  PVC: 'non-lead',
  PE: 'non-lead',
  HDPE: 'non-lead',
  AC: 'non-lead',
  BS: 'non-lead',
};

describe('detroit.json', () => {
  const parsed: unknown = JSON.parse(detroitText);

  it('parses as a JSON object', () => {
    expect(typeof parsed).toBe('object');
    expect(parsed).not.toBeNull();
    expect(Array.isArray(parsed)).toBe(false);
  });

  it('passes assertValidSpec without throwing', () => {
    expectAccepted(parsed);
    expectAccepted(detroitSpec);
  });

  it('holds exactly the 12 listed top-level fields and none of the removed ones', () => {
    expect(Object.keys(parsed as object).sort()).toEqual(
      [
        'key', 'name', 'publisherPage', 'dialect', 'endpoint', 'locality', 'addressField',
        'excludeField', 'excludeValue', 'wholeLine', 'utilitySide', 'homeSide',
      ].sort(),
    );
  });

  it('2.1: wholeLine reads FEDERALCLASSIFICATION with exactly four entries', () => {
    expect(detroitSpec.wholeLine.field).toBe('FEDERALCLASSIFICATION');
    expect(detroitSpec.wholeLine.classMap).toStrictEqual({
      Lead: 'lead',
      Galvanized: 'galvanized-requiring-replacement',
      'Lead Status Unknown': 'unknown',
      'Non-Lead': 'non-lead',
    });
    expect(Object.keys(detroitSpec.wholeLine.classMap)).toHaveLength(4);
  });

  it('2.2: the sides read PUBLICMATERIAL and PRIVATEMATERIAL', () => {
    expect(detroitSpec.utilitySide?.field).toBe('PUBLICMATERIAL');
    expect(detroitSpec.homeSide?.field).toBe('PRIVATEMATERIAL');
  });

  it('2.3: each side holds exactly the 11 listed entries', () => {
    for (const side of [detroitSpec.utilitySide, detroitSpec.homeSide]) {
      expect(side?.classMap).toStrictEqual(SIDE_MAP);
      expect(Object.keys(side?.classMap ?? {})).toHaveLength(11);
    }
  });

  it('2.8: keeps the existing top-level values unchanged', () => {
    const { wholeLine, utilitySide, homeSide, ...rest } = detroitSpec;
    expect(wholeLine).toBeDefined();
    expect(utilitySide).toBeDefined();
    expect(homeSide).toBeDefined();
    expect(rest).toStrictEqual({
      key: 'detroit',
      name: 'Detroit Water and Sewerage Department',
      publisherPage: 'https://detroitmi.gov/LSLR',
      dialect: 'arcgis',
      endpoint:
        'https://utility.arcgis.com/usrsvcs/servers/785ae3fe403c46e48434c9f3108f9c10/rest/services/Service_Lines_Public/FeatureServer/0',
      locality: { city: 'Detroit', state: 'MI' },
      addressField: 'PROPERTYADDRESS',
      excludeField: 'SERVICETYPE',
      excludeValue: 'Fire Line',
    });
  });

  it('uses https for endpoint and publisherPage', () => {
    for (const value of [detroitSpec.endpoint, detroitSpec.publisherPage]) {
      expect(new URL(value).protocol).toBe('https:');
    }
  });

  it('loads through detroitSpec to the same data', () => {
    expect(detroitSpec).toStrictEqual(parsed);
  });
});

describe('assertValidSpec checks', () => {
  it('1.3: rejects a spec without wholeLine and names it', () => {
    const error = thrownBy(detroitWith((s) => delete s.wholeLine));
    expect(error.field).toBe('wholeLine');
    expect(error.message).toContain('wholeLine');
  });

  it('1.3: accepts a spec with wholeLine and no sides', () => {
    expectAccepted(
      detroitWith((s) => {
        delete s.utilitySide;
        delete s.homeSide;
      }),
    );
  });

  it('1.4: rejects a Part field that is not a plain name and names the Part', () => {
    const bad: unknown[] = ['', '1abc', 'has space', 'a-b', "x'y", 'a;b', 42, null, undefined, 'a'.repeat(2049)];
    for (const value of bad) {
      for (const name of ['wholeLine', 'utilitySide', 'homeSide']) {
        const spec = detroitWith((s) => (part(s, name).field = value));
        expect(thrownBy(spec).field).toBe(`${name}.field`);
      }
    }
  });

  it('1.4: accepts the shortest and longest allowed Part field', () => {
    for (const field of ['A', `A${'b'.repeat(2047)}`, 'a_1']) {
      expectAccepted(detroitWith((s) => (part(s, 'wholeLine').field = field)));
    }
  });

  it('1.5: rejects a classMap that is not a plain object and names the Part', () => {
    for (const value of [null, [], ['lead'], 'lead', 7, true, undefined]) {
      const spec = detroitWith((s) => (part(s, 'homeSide').classMap = value));
      expect(thrownBy(spec).field).toBe('homeSide.classMap');
    }
  });

  it('1.5: accepts an empty classMap', () => {
    expectAccepted(detroitWith((s) => (part(s, 'wholeLine').classMap = {})));
  });

  it('1.6: rejects a classMap value outside the four Classes and names the Part and key', () => {
    for (const value of ['safe', 'Lead', 'LEAD', '', 'non-lead ', 3, null]) {
      const spec = detroitWith((s) => ((part(s, 'utilitySide').classMap as Obj).PB = value));
      const error = thrownBy(spec);
      expect(error.field).toBe('utilitySide.classMap.PB');
      expect(error.message).toContain('utilitySide.classMap.PB');
    }
  });

  it('1.6: accepts each of the four Classes as a classMap value', () => {
    for (const cls of CLASSES) {
      expectAccepted(detroitWith((s) => ((part(s, 'wholeLine').classMap as Obj).Lead = cls)));
    }
  });

  it('1.7: rejects an extra key in a Part and names the Part and key', () => {
    for (const name of ['wholeLine', 'utilitySide', 'homeSide']) {
      const spec = detroitWith((s) => (part(s, name).note = 'x'));
      const error = thrownBy(spec);
      expect(error.field).toBe(`${name}.note`);
      expect(error.message).toContain(`${name}.note`);
    }
  });

  it('1.7: accepts a Part with only field and classMap', () => {
    for (const name of ['wholeLine', 'utilitySide', 'homeSide']) {
      const spec = detroitWith(() => undefined);
      expect(Object.keys(part(spec, name)).sort()).toEqual(['classMap', 'field']);
      expectAccepted(spec);
    }
  });

  it('1.8: rejects each removed field as not known', () => {
    const removed: [string, unknown][] = [
      ['wholeLineField', 'FEDERALCLASSIFICATION'],
      ['utilitySideField', 'PUBLICMATERIAL'],
      ['homeSideField', 'PRIVATEMATERIAL'],
      ['classMap', { Lead: 'lead' }],
    ];
    for (const [name, value] of removed) {
      const error = thrownBy(detroitWith((s) => (s[name] = value)));
      expect(error.field).toBe(name);
      expect(error.message).toContain('not a known field');
    }
  });

  it('1.8: accepts a spec that has none of the removed fields', () => {
    const spec = detroitWith(() => undefined);
    for (const name of ['wholeLineField', 'utilitySideField', 'homeSideField', 'classMap']) {
      expect(Object.hasOwn(spec, name)).toBe(false);
    }
    expectAccepted(spec);
  });

  it('1.9: rejects a side that is present but not an object and names it', () => {
    for (const side of ['utilitySide', 'homeSide']) {
      for (const value of ['PUBLICMATERIAL', 42, true, null, [], undefined]) {
        const error = thrownBy(detroitWith((s) => (s[side] = value)));
        expect(error.field).toBe(side);
      }
    }
  });

  it('1.9: accepts a side that is a valid object', () => {
    for (const side of ['utilitySide', 'homeSide']) {
      expectAccepted(detroitWith((s) => (s[side] = { field: 'MATERIAL', classMap: { PB: 'lead' } })));
    }
  });

  it('1.10: accepts all four side combinations', () => {
    const combos: [boolean, boolean][] = [
      [false, false],
      [true, false],
      [false, true],
      [true, true],
    ];
    for (const [utility, home] of combos) {
      const spec = detroitWith((s) => {
        if (!utility) delete s.utilitySide;
        if (!home) delete s.homeSide;
      });
      expect(Object.hasOwn(spec, 'utilitySide')).toBe(utility);
      expect(Object.hasOwn(spec, 'homeSide')).toBe(home);
      expectAccepted(spec);
    }
  });

  it('1.10: a combination still fails when a declared Part is broken', () => {
    const spec = detroitWith((s) => {
      delete s.utilitySide;
      (part(s, 'homeSide').classMap as Obj).PB = 'safe';
    });
    expect(thrownBy(spec).field).toBe('homeSide.classMap.PB');
  });
});

describe('assertValidSpec keeps the existing checks (1.11)', () => {
  it('rejects a non-https endpoint and publisherPage, and accepts https', () => {
    for (const field of ['endpoint', 'publisherPage']) {
      const error = thrownBy(detroitWith((s) => (s[field] = 'http://example.org/a')));
      expect(error.field).toBe(field);
      expect(error.message).toContain('https');
      expectAccepted(detroitWith((s) => (s[field] = 'https://example.org/a')));
    }
  });

  it('rejects a text value of 2,049 characters and accepts 2,048', () => {
    for (const field of ['key', 'name', 'excludeValue']) {
      const error = thrownBy(detroitWith((s) => (s[field] = 'a'.repeat(2049))));
      expect(error.field).toBe(field);
      expectAccepted(detroitWith((s) => (s[field] = 'a'.repeat(2048))));
    }
    const city = thrownBy(detroitWith((s) => ((s.locality as Obj).city = 'a'.repeat(2049))));
    expect(city.field).toBe('locality.city');
    expectAccepted(detroitWith((s) => ((s.locality as Obj).city = 'a'.repeat(2048))));
  });

  it('rejects an endpoint over 2,048 characters', () => {
    const long = `https://example.org/${'a'.repeat(2040)}`;
    expect(long.length).toBeGreaterThan(2048);
    expect(thrownBy(detroitWith((s) => (s.endpoint = long))).field).toBe('endpoint');
  });
});

describe('parseSpec rejections', () => {
  it('accepts the Detroit text', () => {
    expect(parseSpec(detroitText)).toStrictEqual(detroitSpec);
  });

  it('rejects invalid JSON', () => {
    expect(rejection('{ not json').message).toContain('not valid JSON');
  });

  it('rejects a top-level value that is not an object', () => {
    expect(rejection('[]').field).toBe('spec');
  });

  it('rejects a missing field and names it', () => {
    const error = rejection(mutated((o) => delete o.endpoint));
    expect(error.field).toBe('endpoint');
    expect(error.message).toContain('endpoint');
  });

  it('rejects an empty string and names the field', () => {
    expect(rejection(mutated((o) => (o.name = ''))).field).toBe('name');
  });

  it('rejects a non-https endpoint and names the field', () => {
    const error = rejection(mutated((o) => (o.endpoint = 'http://example.org/FeatureServer/0')));
    expect(error.field).toBe('endpoint');
    expect(error.message).toContain('https');
  });

  it('rejects a classMap value outside the four classes', () => {
    expect(
      rejection(mutated((o) => ((part(o, 'wholeLine').classMap as Record<string, string>).Lead = 'safe'))).field,
    ).toBe('wholeLine.classMap.Lead');
  });
});

// Feature: core-slice, Property 16: Invalid specs are rejected and cause zero Network_Calls
// Validates: Requirements 2.7
describe('Property 16: invalid specs are rejected and cause zero Network_Calls', () => {
  interface Mutation {
    apply: (obj: Obj) => void;
    field: string;
  }

  const topFields = [
    'key', 'name', 'publisherPage', 'dialect', 'endpoint', 'locality', 'addressField',
    'excludeField', 'excludeValue', 'wholeLine',
  ];
  const textFields = topFields.filter((f) => f !== 'locality' && f !== 'wholeLine');
  const classKeys = Object.keys(detroitSpec.wholeLine.classMap);
  const wrongTypes: unknown[] = [42, null, true, ['x'], { a: 1 }];

  const removed = fc.constantFrom(...topFields).map(
    (field): Mutation => ({ field, apply: (o) => void delete o[field] }),
  );
  const added = fc.stringMatching(/^[a-z]{1,12}$/).map(
    (tail): Mutation => ({ field: `extra${tail}`, apply: (o) => void (o[`extra${tail}`] = 'x') }),
  );
  const wrongTyped = fc
    .tuple(fc.constantFrom(...textFields, 'locality', 'wholeLine'), fc.constantFrom(...wrongTypes))
    .map(([field, value]): Mutation => ({ field, apply: (o) => void (o[field] = value) }));
  const wrongLocality = fc
    .tuple(fc.constantFrom('city', 'state'), fc.constantFrom(...wrongTypes, ''))
    .map(
      ([part, value]): Mutation => ({
        field: `locality.${part}`,
        apply: (o) => void ((o.locality as Obj)[part] = value),
      }),
    );
  const emptied = fc.constantFrom(...textFields).map(
    (field): Mutation => ({ field, apply: (o) => void (o[field] = '') }),
  );
  const tooLong = fc
    .tuple(fc.constantFrom(...textFields), fc.integer({ min: 2049, max: 4000 }))
    .map(([field, length]): Mutation => ({ field, apply: (o) => void (o[field] = 'a'.repeat(length)) }));
  const badClass = fc
    .tuple(fc.constantFrom(...classKeys), fc.constantFrom('safe', 'Lead', '', 'non-lead ', 'LEAD'))
    .map(
      ([key, value]): Mutation => ({
        field: `wholeLine.classMap.${key}`,
        apply: (o) => void ((part(o, 'wholeLine').classMap as Obj)[key] = value),
      }),
    );
  const notHttps = fc
    .tuple(
      fc.constantFrom('endpoint', 'publisherPage'),
      fc.constantFrom('http://example.org/a', 'ftp://example.org/a', 'example.org/a', 'file:///a', 'not a url'),
    )
    .map(([field, value]): Mutation => ({ field, apply: (o) => void (o[field] = value) }));

  const mutation = fc.oneof(removed, added, wrongTyped, wrongLocality, emptied, tooLong, badClass, notHttps);

  it('parseSpec names the field, and lookup and census make no call', async () => {
    await fc.assert(
      fc.asyncProperty(mutation, async ({ apply, field }) => {
        const obj = JSON.parse(detroitText) as Obj;
        apply(obj);

        let error: unknown;
        try {
          parseSpec(JSON.stringify(obj));
        } catch (e) {
          error = e;
        }
        expect(error).toBeInstanceOf(SpecError);
        // Replacing a whole object (locality, wholeLine) with another object can fail on
        // one of its parts, so the named field may be the mutated field or a path under it.
        const named = (error as SpecError).field;
        expect(named === field || named.startsWith(`${field}.`)).toBe(true);
        expect((error as SpecError).message).toContain(named);

        const transport = createFakeFetch(() => ({ json: {} }));
        const bad = obj as unknown as SourceSpec;
        const looked = await lookup(bad, 'Main Street', { fetch: transport.fetch });
        expect(looked).toStrictEqual({ state: 'source-unavailable' });
        await expect(census(bad, { fetch: transport.fetch, now: () => new Date(0) })).rejects.toMatchObject({
          kind: 'bad-spec',
        });
        expect(transport.calls()).toBe(0);
      }),
      { numRuns: RUNS },
    );
  });
});

// Requirements 2.4, 2.5, 2.6, 2.7, 12.3: values left out of the Detroit maps on purpose.
describe('omitted values read unknown', () => {
  const OMITTED: readonly (readonly [value: string, reason: string])[] = [
    ['UNK', "the utility's record says unknown"],
    ['NA', "the utility's record says unknown"],
    ['STL', 'steel may be galvanized'],
    ['SC', 'spun cast names how a pipe was made, not what it is made of'],
    ['EP', 'a lining or coating that can sit inside a lead pipe'],
    ['PU', 'a lining or coating that can sit inside a lead pipe'],
    ['PO', 'a lining or coating that can sit inside a lead pipe'],
    ['CP', 'concrete is not a service line material, so the value is likely an entry error'],
    ['PCCP', 'concrete is not a service line material, so the value is likely an entry error'],
    ['RCP', 'concrete is not a service line material, so the value is likely an entry error'],
    ['BR', 'brick is not a service line material, so the value is likely an entry error'],
  ];

  const sideKeys = Object.keys(SIDE_MAP);

  function sideClass(result: ReturnType<typeof classifyRecord>, side: 'utilitySide' | 'homeSide'): string {
    const read = result[side];
    if (read === 'not-published') throw new Error(`${side} should be published for Detroit`);
    return read.class;
  }

  it.each(OMITTED)('%s is not in either side map (%s)', (value) => {
    expect(Object.hasOwn(detroitSpec.utilitySide?.classMap ?? {}, value)).toBe(false);
    expect(Object.hasOwn(detroitSpec.homeSide?.classMap ?? {}, value)).toBe(false);
  });

  it.each(OMITTED)('%s reads unknown on both sides (%s)', (value) => {
    const result = classifyRecord({ PUBLICMATERIAL: value, PRIVATEMATERIAL: value }, detroitSpec);
    expect(sideClass(result, 'utilitySide')).toBe('unknown');
    expect(sideClass(result, 'homeSide')).toBe('unknown');
  });

  it.each(OMITTED)('%s reads unknown on one side while the other side is copper (%s)', (value) => {
    const utility = classifyRecord({ PUBLICMATERIAL: value, PRIVATEMATERIAL: 'COP' }, detroitSpec);
    expect(sideClass(utility, 'utilitySide')).toBe('unknown');
    expect(sideClass(utility, 'homeSide')).toBe('non-lead');
    const home = classifyRecord({ PUBLICMATERIAL: 'COP', PRIVATEMATERIAL: value }, detroitSpec);
    expect(sideClass(home, 'utilitySide')).toBe('non-lead');
    expect(sideClass(home, 'homeSide')).toBe('unknown');
  });

  it('the whole-line map holds the four listed keys with the right classes', () => {
    expect(detroitSpec.wholeLine.classMap).toStrictEqual({
      Lead: 'lead',
      Galvanized: 'galvanized-requiring-replacement',
      'Lead Status Unknown': 'unknown',
      'Non-Lead': 'non-lead',
    });
  });

  it('both side maps hold the eleven listed keys with the right classes', () => {
    for (const side of [detroitSpec.utilitySide, detroitSpec.homeSide]) {
      expect(side?.classMap).toStrictEqual(SIDE_MAP);
    }
    expect(SIDE_MAP.PB).toBe('lead');
    expect(SIDE_MAP.GI).toBe('galvanized-requiring-replacement');
    for (const key of sideKeys.filter((k) => k !== 'PB' && k !== 'GI')) {
      expect(SIDE_MAP[key as keyof typeof SIDE_MAP]).toBe('non-lead');
    }
  });

  it('a value in neither list reads unknown on the whole line and on both sides', () => {
    for (const value of ['Lead Free', 'Err:508', '#REF!', 'XYZ', 'pb']) {
      const result = classifyRecord(
        { FEDERALCLASSIFICATION: value, PUBLICMATERIAL: value, PRIVATEMATERIAL: value },
        detroitSpec,
      );
      expect(result.wholeLine.class).toBe('unknown');
      expect(sideClass(result, 'utilitySide')).toBe('unknown');
      expect(sideClass(result, 'homeSide')).toBe('unknown');
    }
  });

  it('a whole-line label is unknown on a side and a side code is unknown on the whole line', () => {
    const result = classifyRecord(
      { FEDERALCLASSIFICATION: 'PB', PUBLICMATERIAL: 'Lead', PRIVATEMATERIAL: 'Non-Lead' },
      detroitSpec,
    );
    expect(result.wholeLine.class).toBe('unknown');
    expect(sideClass(result, 'utilitySide')).toBe('unknown');
    expect(sideClass(result, 'homeSide')).toBe('unknown');
  });
});
