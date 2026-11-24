// Does not cover network use, how the classifier reads a valid spec, or the spec round trip.
// Does not cover the Detroit class maps or the registry in src/specs.ts.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SpecError, assertValidSpec, parseSpec } from '../src/spec.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

type Obj = Record<string, unknown>;

const detroitText = readFileSync(join(PACKAGE_FOLDER, 'sources', 'detroit.json'), 'utf8');

const map = (): Obj => ({ A: 'lead', B: 'non-lead' });
const part = (field: string): Obj => ({ field, classMap: map() });

/** A whole-line spec: Detroit's file, with a second raise-only part on the utility side. */
function wholeLineSpec(): Obj {
  const spec = JSON.parse(detroitText) as Obj;
  (spec.utilitySide as { raiseOnly: Obj[] }).raiseOnly.push(part('POE_UTILITY'));
  return spec;
}

/** A spec with no wholeLine: both sides have an official part and one raise-only part. */
function sidesOnlySpec(): Obj {
  const spec = JSON.parse(detroitText) as Obj;
  delete spec.wholeLine;
  spec.utilitySide = { official: part('UTIL_STATUS'), raiseOnly: [part('UTIL_MATERIAL')] };
  spec.homeSide = { official: part('HOME_STATUS'), raiseOnly: [part('HOME_MATERIAL')] };
  return spec;
}

function change(base: Obj, edit: (spec: Obj) => void): Obj {
  edit(base);
  return base;
}

function rejected(spec: unknown): SpecError {
  try {
    assertValidSpec(spec);
  } catch (error) {
    expect(error).toBeInstanceOf(SpecError);
    return error as SpecError;
  }
  throw new Error('assertValidSpec accepted a spec it should reject');
}

/** Rejected, with the failing path as `field` and also inside the message. */
function expectRejectedAt(spec: unknown, path: string): SpecError {
  const error = rejected(spec);
  expect(error.field).toBe(path);
  expect(error.message).toContain(path);
  return error;
}

describe('valid specs', () => {
  it('accepts Detroit as shipped', () => {
    expect(() => assertValidSpec(JSON.parse(detroitText))).not.toThrow();
    expect(parseSpec(detroitText)).toStrictEqual(JSON.parse(detroitText));
  });

  it('accepts the helper specs the rejection tests start from', () => {
    expect(() => assertValidSpec(wholeLineSpec())).not.toThrow();
    expect(() => assertValidSpec(sidesOnlySpec())).not.toThrow();
  });

  it('accepts one and twenty raise-only parts', () => {
    for (const count of [1, 20]) {
      const spec = change(wholeLineSpec(), (s) => {
        (s.homeSide as Obj).raiseOnly = Array.from({ length: count }, (_, i) => part(`HOME_${i}`));
      });
      expect(() => assertValidSpec(spec)).not.toThrow();
    }
  });
});

describe('1.1: required fields', () => {
  const required = [
    'key', 'name', 'publisherPage', 'dialect', 'endpoint', 'locality', 'addressField', 'addressPattern', 'asOf',
  ];
  it.each(required)('rejects a spec without %s and names it', (field) => {
    expectRejectedAt(change(wholeLineSpec(), (s) => delete s[field]), field);
  });

  it('rejects a value that is not an object', () => {
    for (const value of [null, [], 'spec', 7, undefined]) expectRejectedAt(value, 'spec');
  });
});

describe('1.2: addressPattern', () => {
  it.each(['Prefix', 'PREFIX', 'suffix', '', 'prefix ', 7, null, true, ['prefix']])(
    'rejects %j',
    (value) => {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s.addressPattern = value)), 'addressPattern');
    },
  );

  it('accepts prefix and spaced', () => {
    for (const value of ['prefix', 'spaced']) {
      expect(() => assertValidSpec(change(wholeLineSpec(), (s) => (s.addressPattern = value)))).not.toThrow();
    }
  });
});

describe('1.3: exclude', () => {
  it('rejects an exclude that is not an object', () => {
    for (const value of ['SERVICETYPE', 7, null, []]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s.exclude = value)), 'exclude');
    }
  });

  it('rejects an extra field in exclude', () => {
    expectRejectedAt(change(wholeLineSpec(), (s) => ((s.exclude as Obj).note = 'x')), 'exclude.note');
  });

  it('rejects a missing or bad exclude.field', () => {
    for (const value of [undefined, '', '1abc', 'has space', "x'y", 'a;b', 4, null]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => ((s.exclude as Obj).field = value)), 'exclude.field');
    }
  });

  it('rejects a missing, empty, long or non-string exclude.value', () => {
    for (const value of [undefined, '', 'a'.repeat(2049), 4, null]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => ((s.exclude as Obj).value = value)), 'exclude.value');
    }
  });

  it('accepts exclude.value of 1 and 2048 characters, and no exclude at all', () => {
    for (const value of ['x', 'a'.repeat(2048)]) {
      expect(() => assertValidSpec(change(wholeLineSpec(), (s) => ((s.exclude as Obj).value = value)))).not.toThrow();
    }
    expect(() => assertValidSpec(change(wholeLineSpec(), (s) => delete s.exclude))).not.toThrow();
  });
});

describe('1.4: asOf', () => {
  it('rejects an asOf that is not an object', () => {
    for (const value of ['none', 7, null, []]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s.asOf = value)), 'asOf');
    }
  });

  it('rejects an unknown or missing kind', () => {
    for (const kind of ['row_field', 'None', '', 3, null, undefined]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s.asOf = { kind })), 'asOf.kind');
    }
  });

  it('rejects an extra field on each kind and names it', () => {
    const bad: Obj[] = [
      { kind: 'none', extra: 1 },
      { kind: 'layer-edit', extra: 1 },
      { kind: 'row-field', field: 'EDITED', extra: 1 },
    ];
    for (const asOf of bad) expectRejectedAt(change(wholeLineSpec(), (s) => (s.asOf = asOf)), 'asOf.extra');
  });

  it('rejects a row-field kind with a missing or bad field', () => {
    for (const field of [undefined, '', '1abc', 'a b', 5, null]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s.asOf = { kind: 'row-field', field })), 'asOf.field');
    }
  });

  it('accepts the three kinds', () => {
    for (const asOf of [{ kind: 'none' }, { kind: 'layer-edit' }, { kind: 'row-field', field: 'EDITED' }]) {
      expect(() => assertValidSpec(change(wholeLineSpec(), (s) => (s.asOf = asOf)))).not.toThrow();
    }
  });
});

describe('1.5: wholeLine', () => {
  it('rejects a wholeLine that is not an object', () => {
    for (const value of ['F', 7, null, []]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s.wholeLine = value)), 'wholeLine');
    }
  });

  it('rejects an extra field on the part', () => {
    expectRejectedAt(change(wholeLineSpec(), (s) => ((s.wholeLine as Obj).note = 'x')), 'wholeLine.note');
  });

  it('rejects a missing or bad field', () => {
    for (const value of [undefined, '', '1abc', 'has space', "x'y", 7, null, 'a'.repeat(2049)]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => ((s.wholeLine as Obj).field = value)), 'wholeLine.field');
    }
  });

  it('rejects a classMap that is not a plain object', () => {
    for (const value of [undefined, null, [], ['lead'], 'lead', 7]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => ((s.wholeLine as Obj).classMap = value)), 'wholeLine.classMap');
    }
  });
});

describe('1.6: sides', () => {
  const slots = ['utilitySide', 'homeSide'] as const;

  it('rejects a side that is not an object', () => {
    for (const slot of slots) {
      for (const value of ['MATERIAL', 7, null, []]) {
        expectRejectedAt(change(wholeLineSpec(), (s) => (s[slot] = value)), slot);
      }
    }
  });

  it('rejects a side with neither official nor raiseOnly', () => {
    for (const slot of slots) expectRejectedAt(change(wholeLineSpec(), (s) => (s[slot] = {})), slot);
  });

  it('rejects an extra field on a side', () => {
    for (const slot of slots) {
      expectRejectedAt(change(wholeLineSpec(), (s) => ((s[slot] as Obj).note = 'x')), `${slot}.note`);
    }
  });

  it('rejects an empty raiseOnly list', () => {
    for (const slot of slots) {
      expectRejectedAt(change(wholeLineSpec(), (s) => ((s[slot] as Obj).raiseOnly = [])), `${slot}.raiseOnly`);
    }
  });

  it('rejects a raiseOnly list of 21 parts', () => {
    for (const slot of slots) {
      const spec = change(wholeLineSpec(), (s) => {
        (s[slot] as Obj).raiseOnly = Array.from({ length: 21 }, (_, i) => part(`RAISE_${i}`));
      });
      expectRejectedAt(spec, `${slot}.raiseOnly`);
    }
  });

  it('rejects a raiseOnly that is not a list', () => {
    for (const value of [part('X'), 'X', 7, null]) {
      expectRejectedAt(change(wholeLineSpec(), (s) => ((s.homeSide as Obj).raiseOnly = value)), 'homeSide.raiseOnly');
    }
  });

  it('names the failing raise-only part by index', () => {
    const spec = change(wholeLineSpec(), (s) => {
      (s.utilitySide as { raiseOnly: Obj[] }).raiseOnly[1] = { field: 'POE_UTILITY', classMap: map(), note: 'x' };
    });
    expectRejectedAt(spec, 'utilitySide.raiseOnly[1].note');
  });

  it('rejects an official part with a bad field', () => {
    expectRejectedAt(
      change(sidesOnlySpec(), (s) => ((s.homeSide as { official: Obj }).official.field = 'a b')),
      'homeSide.official.field',
    );
  });
});

describe('1.7: sides needed when there is no wholeLine', () => {
  it('rejects a missing homeSide.official', () => {
    expectRejectedAt(change(sidesOnlySpec(), (s) => delete (s.homeSide as Obj).official), 'homeSide.official');
  });

  it('rejects a missing utilitySide.official', () => {
    expectRejectedAt(change(sidesOnlySpec(), (s) => delete (s.utilitySide as Obj).official), 'utilitySide.official');
  });

  it('rejects a missing side', () => {
    for (const slot of ['utilitySide', 'homeSide']) {
      expectRejectedAt(change(sidesOnlySpec(), (s) => delete s[slot]), slot);
    }
  });

  it('accepts a side with only an official part', () => {
    expect(() => assertValidSpec(change(sidesOnlySpec(), (s) => delete (s.homeSide as Obj).raiseOnly))).not.toThrow();
  });
});

describe('1.8: repeated field names', () => {
  it('names the field and the paths of its first two uses', () => {
    const spec = change(wholeLineSpec(), (s) => {
      (s.utilitySide as { raiseOnly: Obj[] }).raiseOnly[1] = part('FEDERALCLASSIFICATION');
    });
    const error = expectRejectedAt(spec, 'utilitySide.raiseOnly[1].field');
    expect(error.message).toContain('FEDERALCLASSIFICATION');
    expect(error.message).toContain('wholeLine.field');
  });

  it('catches a repeat between addressField, exclude, asOf and a part', () => {
    const cases: [(s: Obj) => void, string][] = [
      [(s) => ((s.exclude as Obj).field = 'PROPERTYADDRESS'), 'exclude.field'],
      [(s) => (s.asOf = { kind: 'row-field', field: 'PROPERTYADDRESS' }), 'asOf.field'],
      [(s) => ((s.wholeLine as Obj).field = 'SERVICETYPE'), 'wholeLine.field'],
      [(s) => ((s.homeSide as { raiseOnly: Obj[] }).raiseOnly[0]!.field = 'PUBLICMATERIAL'), 'homeSide.raiseOnly[0].field'],
    ];
    for (const [edit, path] of cases) expectRejectedAt(change(wholeLineSpec(), edit), path);
  });

  it('compares names case-sensitively', () => {
    const spec = change(wholeLineSpec(), (s) => ((s.wholeLine as Obj).field = 'propertyaddress'));
    expect(() => assertValidSpec(spec)).not.toThrow();
  });
});

describe('1.9: class map values', () => {
  it('names the part and the key for a raise-only part', () => {
    for (const value of ['safe', 'Lead', 'LEAD', '', 'non-lead ', 3, null]) {
      const spec = change(wholeLineSpec(), (s) => {
        ((s.utilitySide as { raiseOnly: Obj[] }).raiseOnly[1]!.classMap as Obj).PB = value;
      });
      expectRejectedAt(spec, 'utilitySide.raiseOnly[1].classMap.PB');
    }
  });

  it('names the part and the key for the wholeLine and an official part', () => {
    expectRejectedAt(
      change(wholeLineSpec(), (s) => ((s.wholeLine as { classMap: Obj }).classMap.Lead = 'safe')),
      'wholeLine.classMap.Lead',
    );
    expectRejectedAt(
      change(sidesOnlySpec(), (s) => ((s.homeSide as { official: { classMap: Obj } }).official.classMap.A = 'x')),
      'homeSide.official.classMap.A',
    );
  });

  it('accepts each of the four classes', () => {
    for (const cls of ['lead', 'galvanized-requiring-replacement', 'unknown', 'non-lead']) {
      const spec = change(wholeLineSpec(), (s) => ((s.wholeLine as { classMap: Obj }).classMap.Lead = cls));
      expect(() => assertValidSpec(spec)).not.toThrow();
    }
  });
});

describe('1.10: unknown fields and wrong types', () => {
  it('rejects a field the schema does not define', () => {
    expectRejectedAt(change(wholeLineSpec(), (s) => (s.extra = 1)), 'extra');
    expectRejectedAt(change(wholeLineSpec(), (s) => ((s.locality as Obj).county = 'x')), 'locality.county');
  });

  it('rejects the old single-field names as unknown fields', () => {
    for (const name of ['wholeLineField', 'utilitySideField', 'homeSideField', 'classMap']) {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s[name] = 'x')), name);
    }
  });

  it('rejects a wrong type or empty value in a text field', () => {
    for (const field of ['key', 'name', 'publisherPage', 'dialect', 'endpoint', 'addressField']) {
      for (const value of [7, null, true, ['x'], '']) {
        expectRejectedAt(change(wholeLineSpec(), (s) => (s[field] = value)), field);
      }
    }
    for (const part of ['city', 'state']) {
      expectRejectedAt(change(wholeLineSpec(), (s) => ((s.locality as Obj)[part] = 7)), `locality.${part}`);
    }
    expectRejectedAt(change(wholeLineSpec(), (s) => (s.locality = 'Detroit')), 'locality');
  });
});

describe('1.11: one failure, with a path', () => {
  it('reports only the first of two broken rules', () => {
    const spec = change(wholeLineSpec(), (s) => {
      s.addressPattern = 'nope';
      s.asOf = { kind: 'nope' };
    });
    const error = expectRejectedAt(spec, 'addressPattern');
    expect(error.message).not.toContain('asOf');
  });

  it('uses dot and bracket notation in the path', () => {
    const spec = change(wholeLineSpec(), (s) => {
      ((s.utilitySide as { raiseOnly: Obj[] }).raiseOnly[1]!.classMap as Obj).PB = 'maybe';
    });
    expect(rejected(spec).field).toBe('utilitySide.raiseOnly[1].classMap.PB');
  });

  it('parseSpec rejects the same way and refuses invalid JSON', () => {
    const text = JSON.stringify(change(wholeLineSpec(), (s) => (s.addressPattern = 'nope')));
    expect(() => parseSpec(text)).toThrow(SpecError);
    expect(() => parseSpec('{ not json')).toThrow(/not valid JSON/);
  });
});

describe('1.12: https and length checks', () => {
  it('rejects a non-https endpoint and publisherPage', () => {
    for (const field of ['endpoint', 'publisherPage']) {
      for (const value of ['http://example.org/a', 'ftp://example.org/a', 'example.org/a', 'not a url']) {
        expectRejectedAt(change(wholeLineSpec(), (s) => (s[field] = value)), field);
      }
    }
  });

  it('rejects a text value of 2049 characters and accepts 2048', () => {
    for (const field of ['key', 'name']) {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s[field] = 'a'.repeat(2049))), field);
      expect(() => assertValidSpec(change(wholeLineSpec(), (s) => (s[field] = 'a'.repeat(2048))))).not.toThrow();
    }
    expectRejectedAt(
      change(wholeLineSpec(), (s) => ((s.locality as Obj).city = 'a'.repeat(2049))),
      'locality.city',
    );
  });
});

describe('1.13: excludeField and excludeValue', () => {
  it.each(['excludeField', 'excludeValue'])('rejects %s and names it', (field) => {
    const error = expectRejectedAt(change(wholeLineSpec(), (s) => (s[field] = 'x')), field);
    expect(error.message).toContain('exclude');
  });

  it('rejects the old Detroit shape', () => {
    const spec = change(wholeLineSpec(), (s) => {
      delete s.exclude;
      s.excludeField = 'SERVICETYPE';
      s.excludeValue = 'Fire Line';
    });
    expectRejectedAt(spec, 'excludeField');
  });
});

describe('5.1-5.3: timeoutMs', () => {
  it.each([999, 30001, 1.5, '30000', -1, -30000, NaN, Infinity, null, true])('rejects %j', (value) => {
    expectRejectedAt(change(wholeLineSpec(), (s) => (s.timeoutMs = value)), 'timeoutMs');
  });

  it('accepts the bounds 1000 and 30000, and a spec without timeoutMs', () => {
    for (const value of [1000, 30000]) {
      expect(() => assertValidSpec(change(wholeLineSpec(), (s) => (s.timeoutMs = value)))).not.toThrow();
    }
    expect(() => assertValidSpec(change(wholeLineSpec(), (s) => delete s.timeoutMs))).not.toThrow();
  });
});

describe('1.1-1.4, 13.5: cityField', () => {
  it.each(['', '1abc', 'has space', "x'y", 'a;b', 4, null, true])('rejects %j', (value) => {
    expectRejectedAt(change(wholeLineSpec(), (s) => (s.cityField = value)), 'cityField');
  });

  it('names the field and the paths of its first two uses when it repeats addressField', () => {
    const error = expectRejectedAt(change(wholeLineSpec(), (s) => (s.cityField = 'PROPERTYADDRESS')), 'cityField');
    expect(error.message).toContain('PROPERTYADDRESS');
    expect(error.message).toContain('addressField');
  });

  it('accepts a plain name, and a spec with neither cityField nor timeoutMs', () => {
    expect(() => assertValidSpec(change(wholeLineSpec(), (s) => (s.cityField = 'CITY')))).not.toThrow();
    const spec = change(wholeLineSpec(), (s) => {
      delete s.cityField;
      delete s.timeoutMs;
    });
    expect(() => assertValidSpec(spec)).not.toThrow();
  });
});

describe('8.2, 8.4, 8.5, 8.7: groupTimeoutMs', () => {
  it.each([999, 120001, 1.5, '120000', -1, NaN, Infinity, null, true])('rejects %j', (value) => {
    expectRejectedAt(change(wholeLineSpec(), (s) => (s.groupTimeoutMs = value)), 'groupTimeoutMs');
  });

  it('accepts the bounds 1000 and 120000', () => {
    for (const value of [1000, 120000]) {
      expect(() => assertValidSpec(change(wholeLineSpec(), (s) => (s.groupTimeoutMs = value)))).not.toThrow();
    }
  });

  it('accepts a groupTimeoutMs smaller than timeoutMs', () => {
    const spec = change(wholeLineSpec(), (s) => {
      s.timeoutMs = 30000;
      s.groupTimeoutMs = 2000;
    });
    expect(() => assertValidSpec(spec)).not.toThrow();
  });
});

describe('1.2-1.4: Socrata endpoint rule', () => {
  const host = 'https://data.example.org';
  const good = `${host}/resource/abcd-1234.json`;
  const socrataWith = (endpoint: string): Obj =>
    change(wholeLineSpec(), (s) => {
      s.dialect = 'socrata';
      s.endpoint = endpoint;
    });
  const arcgisWith = (endpoint: string): Obj => change(wholeLineSpec(), (s) => (s.endpoint = endpoint));

  const bad: [string, string][] = [
    ['upper-case id letter', `${host}/resource/Abcd-1234.json`],
    ['wrong id length', `${host}/resource/abc-1234.json`],
    ['missing hyphen', `${host}/resource/abcd1234.json`],
    ['query string', `${good}?a=1`],
    ['fragment', `${good}#top`],
    ['port', 'https://data.example.org:8443/resource/abcd-1234.json'],
    ['user name', 'https://someone@data.example.org/resource/abcd-1234.json'],
    ['extra path segment', `${good}/more`],
    ['http scheme', `http://data.example.org/resource/abcd-1234.json`],
  ];

  it('accepts a plain Socrata endpoint', () => {
    expect(() => assertValidSpec(socrataWith(good))).not.toThrow();
  });

  it.each(bad)('rejects %s for socrata at endpoint', (_name, endpoint) => {
    expectRejectedAt(socrataWith(endpoint), 'endpoint');
  });

  it.each(bad)('judges %s for arcgis by the https rule only', (name, endpoint) => {
    if (name === 'http scheme') {
      expectRejectedAt(arcgisWith(endpoint), 'endpoint');
    } else {
      expect(() => assertValidSpec(arcgisWith(endpoint))).not.toThrow();
    }
  });
});

describe('8.2, 11.2, 11.3, 11.8: zipField, locality.city and dialect', () => {
  it.each(['', '1abc', 'has space', "x'y", 'a;b', 4, null, true])('rejects zipField %j', (value) => {
    expectRejectedAt(change(wholeLineSpec(), (s) => (s.zipField = value)), 'zipField');
  });

  it('names the field and the paths of its first two uses when zipField repeats addressField', () => {
    const error = expectRejectedAt(change(wholeLineSpec(), (s) => (s.zipField = 'PROPERTYADDRESS')), 'zipField');
    expect(error.message).toContain('PROPERTYADDRESS');
    expect(error.message).toContain('addressField');
  });

  it('accepts a spec with zipField and no locality.city', () => {
    const spec = change(wholeLineSpec(), (s) => {
      s.zipField = 'ZIP_CODE';
      delete (s.locality as Obj).city;
    });
    expect(() => assertValidSpec(spec)).not.toThrow();
  });

  it('rejects a spec with neither zipField nor locality.city', () => {
    expectRejectedAt(change(wholeLineSpec(), (s) => delete (s.locality as Obj).city), 'locality.city');
  });

  it('rejects an unknown dialect at dialect', () => {
    for (const value of ['CKAN', 'Socrata', 'ARCGIS']) {
      expectRejectedAt(change(wholeLineSpec(), (s) => (s.dialect = value)), 'dialect');
    }
  });
});

describe('8.9: the reserved field name n', () => {
  const dialects: [string, string][] = [
    ['arcgis', 'https://data.example.org/arcgis/rest/services/x/FeatureServer/0'],
    ['socrata', 'https://data.example.org/resource/abcd-1234.json'],
  ];
  const slots: [string, (s: Obj, name: string) => void][] = [
    ['addressField', (s, name) => (s.addressField = name)],
    ['cityField', (s, name) => (s.cityField = name)],
    ['zipField', (s, name) => (s.zipField = name)],
    ['wholeLine.field', (s, name) => ((s.wholeLine as Obj).field = name)],
    ['utilitySide.raiseOnly[0].field', (s, name) => ((s.utilitySide as { raiseOnly: Obj[] }).raiseOnly[0]!.field = name)],
    ['homeSide.raiseOnly[0].field', (s, name) => ((s.homeSide as { raiseOnly: Obj[] }).raiseOnly[0]!.field = name)],
  ];
  const specFor = (dialect: string, endpoint: string, edit: (s: Obj) => void): Obj =>
    change(wholeLineSpec(), (s) => {
      s.dialect = dialect;
      s.endpoint = endpoint;
      s.cityField = 'CITY';
      edit(s);
    });

  for (const [dialect, endpoint] of dialects) {
    for (const name of ['n', 'N']) {
      it.each(slots)(`rejects "${name}" in %s for ${dialect}`, (path, put) => {
        expectRejectedAt(specFor(dialect, endpoint, (s) => put(s, name)), path);
      });
    }

    it.each(['nn', 'n1', 'street_n'])(`accepts "%s" in every field slot for ${dialect}`, (name) => {
      for (const [, put] of slots) {
        expect(() => assertValidSpec(specFor(dialect, endpoint, (s) => put(s, name)))).not.toThrow();
      }
    });
  }
});

describe('ckan: validator examples', () => {
  const host = 'https://data.example.org';
  const path = '/api/3/action/datastore_search_sql';
  const goodEndpoint = `${host}${path}`;
  const lead = '2ddfd798-b71a-4f78-bc17-8c54c6a30511';
  const addresses = '65855e14-549e-4992-b5be-d629afc676fa';

  /** A split-pattern ckan spec built from Detroit's file, with one joined address table. */
  function ckanSpec(): Obj {
    return change(wholeLineSpec(), (s) => {
      s.dialect = 'ckan';
      s.endpoint = goodEndpoint;
      s.resource = lead;
      s.addressTable = { resource: addresses, key: 'PARID', leadKey: 'parcel_id' };
      s.addressPattern = 'split';
      s.houseNumberField = 'HOUSENUM';
    });
  }

  it('accepts the base ckan spec', () => {
    expect(() => assertValidSpec(ckanSpec())).not.toThrow();
    expect(() => assertValidSpec(change(ckanSpec(), (s) => delete s.addressTable))).not.toThrow();
  });

  const badEndpoints: [string, string][] = [
    ['upper-case host letter', `https://Data.example.org${path}`],
    ['port', `https://data.example.org:8443${path}`],
    ['explicit default port', `https://data.example.org:443${path}`],
    ['user name', `https://someone@data.example.org${path}`],
    ['query string', `${goodEndpoint}?a=1`],
    ['empty query', `${goodEndpoint}?`],
    ['fragment', `${goodEndpoint}#top`],
    ['trailing slash', `${goodEndpoint}/`],
    ['different path', `${host}/api/3/action/datastore_search`],
    ['extra path segment', `${goodEndpoint}/more`],
    ['dot segments', `${host}/api/3/action/../action/datastore_search_sql`],
    ['http scheme', `http://data.example.org${path}`],
  ];

  it.each(badEndpoints)('rejects %s for ckan at endpoint', (_name, endpoint) => {
    expectRejectedAt(change(ckanSpec(), (s) => (s.endpoint = endpoint)), 'endpoint');
  });

  it.each(badEndpoints)('judges %s for arcgis by the https rule only', (name, endpoint) => {
    const spec = change(wholeLineSpec(), (s) => (s.endpoint = endpoint));
    if (name === 'http scheme') expectRejectedAt(spec, 'endpoint');
    else expect(() => assertValidSpec(spec)).not.toThrow();
  });

  it.each(badEndpoints)('rejects %s for socrata at endpoint, as the ckan path is not a resource path', (_name, endpoint) => {
    const spec = change(wholeLineSpec(), (s) => {
      s.dialect = 'socrata';
      s.endpoint = endpoint;
    });
    expectRejectedAt(spec, 'endpoint');
  });

  describe('resource', () => {
    it('rejects a ckan spec with no resource', () => {
      expectRejectedAt(change(ckanSpec(), (s) => delete s.resource), 'resource');
    });

    it.each([
      ['upper-case UUID', lead.toUpperCase()],
      ['one character short', lead.slice(1)],
      ['one character long', `${lead}0`],
      ['a quote in place of a digit', `${lead.slice(0, -1)}"`],
      ['a quote appended', `${lead}"`],
      ['not text', 7],
    ])('rejects %s at resource', (_name, value) => {
      expectRejectedAt(change(ckanSpec(), (s) => (s.resource = value)), 'resource');
    });

    it('rejects resource on a non-ckan spec', () => {
      for (const dialect of ['arcgis', 'socrata']) {
        const spec = change(wholeLineSpec(), (s) => {
          s.dialect = dialect;
          if (dialect === 'socrata') s.endpoint = 'https://data.example.org/resource/abcd-1234.json';
          s.resource = lead;
        });
        expectRejectedAt(spec, 'resource');
      }
    });

    it('rejects addressTable on a non-ckan spec', () => {
      for (const dialect of ['arcgis', 'socrata']) {
        const spec = change(wholeLineSpec(), (s) => {
          s.dialect = dialect;
          if (dialect === 'socrata') s.endpoint = 'https://data.example.org/resource/abcd-1234.json';
          s.addressTable = { resource: addresses, key: 'PARID', leadKey: 'parcel_id' };
        });
        expectRejectedAt(spec, 'addressTable');
      }
    });
  });

  describe('addressTable', () => {
    it('rejects a value that is not an object', () => {
      for (const value of ['t', 7, null, []]) {
        expectRejectedAt(change(ckanSpec(), (s) => (s.addressTable = value)), 'addressTable');
      }
    });

    it('rejects an extra key and names it', () => {
      expectRejectedAt(change(ckanSpec(), (s) => ((s.addressTable as Obj).note = 'x')), 'addressTable.note');
    });

    it.each(['resource', 'key', 'leadKey'])('rejects a missing %s and names it', (name) => {
      expectRejectedAt(change(ckanSpec(), (s) => delete (s.addressTable as Obj)[name]), `addressTable.${name}`);
    });

    it('rejects a bad resource', () => {
      for (const value of [addresses.toUpperCase(), addresses.slice(1), `${addresses.slice(0, -1)}"`, 3]) {
        expectRejectedAt(change(ckanSpec(), (s) => ((s.addressTable as Obj).resource = value)), 'addressTable.resource');
      }
    });

    it.each(['key', 'leadKey'])('rejects a %s that is not an identifier', (name) => {
      for (const value of ['', '_id', '1abc', 'a b', 'a"b', "a'b", 'a;b', 'n', 4, null]) {
        expectRejectedAt(change(ckanSpec(), (s) => ((s.addressTable as Obj)[name] = value)), `addressTable.${name}`);
      }
    });
  });

  describe('houseNumberField and the split pattern', () => {
    it('rejects the split pattern without houseNumberField', () => {
      expectRejectedAt(change(ckanSpec(), (s) => delete s.houseNumberField), 'houseNumberField');
    });

    it('rejects a houseNumberField that is not an identifier', () => {
      for (const value of ['', '_id', '1abc', 'a b', "a'b", 4, null]) {
        expectRejectedAt(change(ckanSpec(), (s) => (s.houseNumberField = value)), 'houseNumberField');
      }
    });

    it.each(['prefix', 'spaced'])('rejects houseNumberField with the %s pattern', (pattern) => {
      expectRejectedAt(change(ckanSpec(), (s) => (s.addressPattern = pattern)), 'houseNumberField');
      expectRejectedAt(
        change(wholeLineSpec(), (s) => {
          s.addressPattern = pattern;
          s.houseNumberField = 'HOUSENUM';
        }),
        'houseNumberField',
      );
    });

    it('accepts the split pattern for arcgis and socrata when houseNumberField is declared', () => {
      expect(() =>
        assertValidSpec(
          change(wholeLineSpec(), (s) => {
            s.addressPattern = 'split';
            s.houseNumberField = 'HOUSENUM';
          }),
        ),
      ).not.toThrow();
    });

    it('names the field and the paths of its first two uses when houseNumberField repeats addressField', () => {
      const error = expectRejectedAt(
        change(ckanSpec(), (s) => (s.houseNumberField = 'PROPERTYADDRESS')),
        'houseNumberField',
      );
      expect(error.message).toContain('PROPERTYADDRESS');
      expect(error.message).toContain('addressField');
    });

    it('checks houseNumberField after zipField, so the repeat is reported at houseNumberField', () => {
      const error = expectRejectedAt(change(ckanSpec(), (s) => (s.zipField = 'HOUSENUM')), 'houseNumberField');
      expect(error.message).toContain('HOUSENUM');
      expect(error.message).toContain('zipField');
    });

    it('does not count addressTable.key or addressTable.leadKey as declared fields', () => {
      const spec = change(ckanSpec(), (s) => {
        s.addressTable = { resource: addresses, key: 'PROPERTYADDRESS', leadKey: 'HOUSENUM' };
      });
      expect(() => assertValidSpec(spec)).not.toThrow();
    });
  });

  describe('a declared field named _id', () => {
    const slots: [string, (s: Obj) => void][] = [
      ['addressField', (s) => (s.addressField = '_id')],
      ['cityField', (s) => (s.cityField = '_id')],
      ['zipField', (s) => (s.zipField = '_id')],
      ['houseNumberField', (s) => (s.houseNumberField = '_id')],
      ['exclude.field', (s) => ((s.exclude as Obj).field = '_id')],
      ['wholeLine.field', (s) => ((s.wholeLine as Obj).field = '_id')],
    ];
    it.each(slots)('is rejected at %s', (path, put) => {
      expectRejectedAt(change(ckanSpec(), put), path);
    });
  });
});
