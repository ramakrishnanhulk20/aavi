// Does not cover spec validation rules, the network, or Detroit's class map.
// Lookup and census use of these specs is covered by cities.replay.test.ts.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { classifyRecord } from '../src/classify.js';
import { specFor, specs } from '../src/specs.js';
import type { Class, SourceSpec } from '../src/types.js';
import { PACKAGE_FOLDER } from './helpers/packageFolder.js';

type ClassMap = Record<string, Class>;
const NL = 'non-lead';
const LD = 'lead';
const UN = 'unknown';
const GZ = 'galvanized-requiring-replacement';

const NUMERIC_STATUS: ClassMap = { '0': UN, '1': LD, '2': NL, '3': GZ };
const DALLAS_MATERIAL: ClassMap = {
  'Non-Lead - Copper': NL,
  'Non-Lead - Plastic': NL,
  'Non-Lead - Other': NL,
  Ductile: NL,
  Galvanized: GZ,
  Lead: LD,
  'Lead-lined galvanized': LD,
  'Unknown - Material Unknown': UN,
  'Unknown - Likely Lead': UN,
  'Unknown - Unlikely Lead': UN,
};
const STLOUIS_MATERIAL: ClassMap = {
  '0': UN,
  '81': NL,
  '83': NL,
  '84': NL,
  '88': NL,
  '89': GZ,
  '93': NL,
  '94': NL,
  '109': LD,
  '110': NL,
};
const DC_MATERIAL: ClassMap = {
  COPPER: NL,
  'NON-LEAD': NL,
  BRASS: NL,
  'BRASS AND COPPER': NL,
  BRASS_CU: NL,
  DUCTILE: NL,
  'DUCTILE IRON': NL,
  CASTIRON: NL,
  'CAST IRON': NL,
  'PLASTIC OR PVC TYPE': NL,
  PLAST_CU: NL,
  'GALVANIZED IRON': GZ,
  'GALVANIZED IRON AND COPPER': GZ,
  'GALVANIZED IRON AND BRASS': GZ,
  LEAD: LD,
  'LEAD AND COPPER': LD,
  'LEAD AND BRASS': LD,
  LEAD_BRASS: LD,
  LEAD_CU: LD,
  LEAD_GALV: LD,
  'IRON WITH LEAD': LD,
  'IRON AND LEAD': LD,
  'GALVANIZED IRON WITH LEAD': LD,
  'NO INFORMATION': UN,
  'IRON AND COPPER': UN,
  'BRASS AND IRON': UN,
  'IRON AND BRASS': UN,
};
const DC_POE: ClassMap = {
  Copper: NL,
  Brass: NL,
  Plastic: NL,
  Galvanized: GZ,
  Lead: LD,
};
const PHILLY_PART: ClassMap = { Lead: LD, Galvanized: GZ, 'Non-Lead': NL, 'No Record': UN };
const AKRON_MATERIAL: ClassMap = {
  PB: LD,
  PBG: LD,
  GAL: GZ,
  OT: NL,
  CU: NL,
  PL: NL,
  LPB: UN,
  UPB: UN,
  MU: UN,
};

// Every class map the appendix declares, by city and then by the spec path that holds it.
const APPENDIX: Record<string, Record<string, { field: string; classMap: ClassMap }>> = {
  denver: {
    wholeLine: {
      field: 'lsli_final_lead_cat',
      classMap: {
        'No lead service line. Not included in Lead Reduction Program.': NL,
        'Confirmed lead service line; included in the Lead Reduction Program.': LD,
        'Unknown; likely to have lead service line. Included in the Lead Reduction Program.': UN,
        'Unknown; unlikely to have lead service line. Not included in the Lead Reduction Program.': UN,
      },
    },
  },
  philadelphia: {
    wholeLine: {
      field: 'SLClass',
      classMap: { Lead: LD, Galvanized: GZ, Unknown: UN, 'Non-Lead': NL },
    },
    'utilitySide.raiseOnly.0': { field: 'MainToCurb_Material', classMap: PHILLY_PART },
    'homeSide.raiseOnly.0': { field: 'CurbToMeter_Material', classMap: PHILLY_PART },
  },
  dallas: {
    wholeLine: {
      field: 'bothsidesstatus',
      classMap: { Unknown: UN, Lead: LD, 'Non-Lead': NL, 'Galvanized Requiring Replacement': GZ },
    },
    'utilitySide.official': { field: 'utilstatus', classMap: NUMERIC_STATUS },
    'utilitySide.raiseOnly.0': { field: 'utilmaterial', classMap: DALLAS_MATERIAL },
    'homeSide.official': { field: 'custstatus', classMap: NUMERIC_STATUS },
    'homeSide.raiseOnly.0': { field: 'custmaterial', classMap: DALLAS_MATERIAL },
  },
  stlouis: {
    'utilitySide.official': { field: 'utilstatus', classMap: NUMERIC_STATUS },
    'utilitySide.raiseOnly.0': { field: 'utilmaterial', classMap: STLOUIS_MATERIAL },
    'homeSide.official': { field: 'custstatus', classMap: NUMERIC_STATUS },
    'homeSide.raiseOnly.0': { field: 'custmaterial', classMap: STLOUIS_MATERIAL },
  },
  dc: {
    'utilitySide.official': { field: 'PublicServiceMaterial', classMap: DC_MATERIAL },
    'homeSide.official': { field: 'PrivateServiceMaterial', classMap: DC_MATERIAL },
    'homeSide.raiseOnly.0': { field: 'POEServiceMaterialType', classMap: DC_POE },
  },
  akron: {
    'utilitySide.official': { field: 'Material_S', classMap: AKRON_MATERIAL },
    'homeSide.official': { field: 'Material_HL', classMap: AKRON_MATERIAL },
  },
};

// Every place a spec can hold a part.
function partPaths(spec: SourceSpec): string[] {
  const paths: string[] = [];
  if (spec.wholeLine) paths.push('wholeLine');
  for (const side of ['utilitySide', 'homeSide'] as const) {
    const s = spec[side];
    if (!s) continue;
    if (s.official) paths.push(`${side}.official`);
    (s.raiseOnly ?? []).forEach((_, i) => paths.push(`${side}.raiseOnly.${i}`));
  }
  return paths;
}

function partAt(spec: SourceSpec, path: string): { field: string; classMap: unknown } | undefined {
  const [head, kind, index] = path.split('.');
  if (head === 'wholeLine') return spec.wholeLine;
  const side = spec[head as 'utilitySide' | 'homeSide'];
  if (kind === 'official') return side?.official;
  return side?.raiseOnly?.[Number(index)];
}

function need(key: string): SourceSpec {
  const spec = specFor(key);
  if (!spec) throw new Error(`no spec registered for ${key}`);
  return spec;
}

describe('registry', () => {
  it('holds at least one spec, each stored under its own key', () => {
    expect(specs.size).toBeGreaterThan(0);
    for (const [key, spec] of specs) expect(spec.key).toBe(key);
  });

  it('returns the spec whose key equals the lookup key', () => {
    for (const key of specs.keys()) expect(specFor(key)?.key).toBe(key);
  });

  it('has no unregistered or missing file in sources/', () => {
    const files = readdirSync(join(PACKAGE_FOLDER, 'sources'))
      .filter((f) => f.endsWith('.json'))
      .map((f) => f.slice(0, -'.json'.length));
    expect(files.sort()).toEqual([...specs.keys()].sort());
  });

  it('does not find inherited names', () => {
    expect(specFor('constructor')).toBeUndefined();
    expect(specFor('__proto__')).toBeUndefined();
  });
});

describe('class maps equal the design appendix', () => {
  for (const [city, parts] of Object.entries(APPENDIX)) {
    describe(city, () => {
      it('declares exactly the parts the appendix lists', () => {
        expect(partPaths(need(city)).sort()).toEqual(Object.keys(parts).sort());
      });

      for (const [path, expected] of Object.entries(parts)) {
        it(`${path} has the appendix field and every entry`, () => {
          const part = partAt(need(city), path);
          expect(part?.field).toBe(expected.field);
          // toStrictEqual fails on a missing, extra or changed entry.
          expect(part?.classMap).toStrictEqual(expected.classMap);
        });
      }
    });
  }
});

describe('classifier examples on the new specs', () => {
  const dc = () => need('dc');
  const dcRow = (over: Record<string, unknown>) => ({
    PublicServiceMaterial: 'COPPER',
    PrivateServiceMaterial: 'COPPER',
    POEServiceMaterialType: 'Copper',
    ...over,
  });

  it('DC "LEAD AND COPPER" reads lead, never copper', () => {
    const r = classifyRecord(dcRow({ PublicServiceMaterial: 'LEAD AND COPPER' }), dc());
    expect(r.utilitySide).toMatchObject({ class: 'lead' });
    expect(r.overall).toBe('lead');
  });

  it('DC "LEAD" followed by a newline reads lead', () => {
    const r = classifyRecord(dcRow({ PrivateServiceMaterial: 'LEAD\n' }), dc());
    expect(r.homeSide).toMatchObject({ class: 'lead' });
  });

  it('an empty POEServiceMaterialType reads unknown for that raise-only part', () => {
    const r = classifyRecord(dcRow({ POEServiceMaterialType: '' }), dc());
    const side = r.homeSide;
    if (side === 'not-published') throw new Error('home side should be published');
    const poe = side.parts.find((p) => p.field === 'POEServiceMaterialType');
    expect(poe?.class).toBe('unknown');
    expect(poe?.role).toBe('raise-only');
  });

  it('Dallas and St. Louis numeric codes read by their decimal text', () => {
    const dallas = classifyRecord(
      { bothsidesstatus: 'Non-Lead', utilstatus: 1, custstatus: 2, utilmaterial: null, custmaterial: null },
      need('dallas'),
    );
    expect(dallas.utilitySide).toMatchObject({ class: 'lead' });
    expect(dallas.homeSide).toMatchObject({ class: 'non-lead' });

    const stl = classifyRecord(
      { utilstatus: 2, custstatus: 2, utilmaterial: 109, custmaterial: 81 },
      need('stlouis'),
    );
    expect(stl.utilitySide).toMatchObject({ class: 'lead' });
    expect(stl.homeSide).toMatchObject({ class: 'non-lead' });
    expect(stl.overall).toBe('lead');
  });

  it('an unlisted value reads unknown', () => {
    const r = classifyRecord(
      { utilstatus: 7, custstatus: 2, utilmaterial: 999, custmaterial: 81 },
      need('stlouis'),
    );
    expect(r.utilitySide).toMatchObject({ class: 'unknown' });
    expect(r.overall).toBe('unknown');
  });

  it('a spec with no wholeLine reads non-lead only when both official parts read non-lead', () => {
    const stl = need('stlouis');
    expect(stl.wholeLine).toBeUndefined();
    const both = classifyRecord(
      { utilstatus: 2, custstatus: 2, utilmaterial: 81, custmaterial: 81 },
      stl,
    );
    expect(both.overall).toBe('non-lead');
    const oneUnknown = classifyRecord(
      { utilstatus: 2, custstatus: 0, utilmaterial: 81, custmaterial: 81 },
      stl,
    );
    expect(oneUnknown.overall).toBe('unknown');
    const oneMissing = classifyRecord({ utilstatus: 2, utilmaterial: 81, custmaterial: 81 }, stl);
    expect(oneMissing.overall).toBe('unknown');
  });
});

// The object under "Pittsburgh file" in the ckan-pittsburgh design.
const PITTSBURGH_DESIGN = {
  key: 'pittsburgh',
  name: 'Western Pennsylvania Regional Data Center, Parcel-level Lead Hazard Data',
  order: 9,
  testBuilding: { number: '414', typedStreet: 'Grant St', word: 'GRANT', tail: 'Pittsburgh, PA 15219' },
  publisherPage: 'https://data.wprdc.org/dataset/lead-risk',
  dialect: 'ckan',
  endpoint: 'https://data.wprdc.org/api/3/action/datastore_search_sql',
  resource: '2ddfd798-b71a-4f78-bc17-8c54c6a30511',
  addressTable: { resource: '65855e14-549e-4992-b5be-d629afc676fa', key: 'PARID', leadKey: 'parcel_id' },
  locality: { state: 'PA', stateFips: '42', countyGeoids: ['42003'] },
  addressField: 'PROPERTYADDRESS',
  houseNumberField: 'PROPERTYHOUSENUM',
  fractionField: 'PROPERTYFRACTION',
  unitField: 'PROPERTYUNIT',
  addressPattern: 'split',
  zipField: 'PROPERTYZIP',
  timeoutMs: 30000,
  asOf: { kind: 'layer-edit' },
  utilitySide: {
    official: {
      field: 'public_status',
      classMap: { LEAD: 'lead', 'NOT LEAD': 'non-lead', UNKNOWN: 'unknown' },
    },
  },
  homeSide: {
    official: {
      field: 'private_status',
      classMap: { LEAD: 'lead', 'NOT LEAD': 'non-lead', UNKNOWN: 'unknown' },
    },
  },
};

describe('pittsburgh spec', () => {
  const row = (pub: unknown, priv: unknown) => ({ public_status: pub, private_status: priv });

  it('file equals the object in the design, entry by entry', () => {
    const parsed = JSON.parse(readFileSync(join(PACKAGE_FOLDER, 'sources', 'pittsburgh.json'), 'utf8'));
    // The fingerprint is pasted by the owner after a live read, so only its form is pinned here.
    const { fieldsHash, ...rest } = parsed;
    expect(fieldsHash).toMatch(/^[0-9a-f]{64}$/);
    expect(rest).toStrictEqual(PITTSBURGH_DESIGN);
  });

  it('both class maps list exactly LEAD, NOT LEAD and UNKNOWN', () => {
    const spec = need('pittsburgh');
    for (const map of [spec.utilitySide?.official?.classMap, spec.homeSide?.official?.classMap]) {
      expect(Object.keys(map ?? {}).sort()).toEqual(['LEAD', 'NOT LEAD', 'UNKNOWN']);
    }
  });

  it('declares no wholeLine, cityField, exclude or groupTimeoutMs', () => {
    const spec = need('pittsburgh') as unknown as Record<string, unknown>;
    for (const name of ['wholeLine', 'cityField', 'exclude', 'groupTimeoutMs']) {
      expect(name in spec).toBe(false);
    }
  });

  it('NOT LEAD on both sides reads non-lead', () => {
    const r = classifyRecord(row('NOT LEAD', 'NOT LEAD'), need('pittsburgh'));
    expect(r.utilitySide).toMatchObject({ class: NL });
    expect(r.homeSide).toMatchObject({ class: NL });
    expect(r.overall).toBe(NL);
  });

  it('NO LINE, blanks, null, lower case, unlisted text and non-text values read unknown', () => {
    const spec = need('pittsburgh');
    for (const value of ['NO LINE', '', ' ', 'not lead', 'Not Lead', 'COPPER', 'NOT  LEAD', 5, true, {}, null]) {
      const r = classifyRecord(row(value, 'NOT LEAD'), spec);
      expect(r.utilitySide).toMatchObject({ class: UN });
      expect(r.overall).toBe(UN);
    }
  });

  it('UNKNOWN on one side and null on the other reads unknown overall', () => {
    const r = classifyRecord(row('UNKNOWN', null), need('pittsburgh'));
    expect(r.overall).toBe(UN);
  });

  it('LEAD on one side and NOT LEAD on the other reads lead', () => {
    const spec = need('pittsburgh');
    expect(classifyRecord(row('LEAD', 'NOT LEAD'), spec).overall).toBe(LD);
    expect(classifyRecord(row('NOT LEAD', 'LEAD'), spec).overall).toBe(LD);
  });
});

describe('nys spec', () => {
  const NYS_HASH = '4f401e3a87406cddfb0adedb0f409d97a1f6e26a385193cbf47bba1b33264962';
  const row = (over: Record<string, unknown>) => ({
    sl_category: 'Non-Lead',
    current_public_side_sl: 'Copper',
    customer_sl_material: 'Copper',
    ...over,
  });
  const homePart = (r: ReturnType<typeof classifyRecord>) => {
    if (r.homeSide === 'not-published') throw new Error('home side should be published');
    return r.homeSide;
  };

  it('file bytes match the reviewed SHA-256', () => {
    const bytes = readFileSync(join(PACKAGE_FOLDER, 'sources', 'nys.json'));
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(NYS_HASH);
  });

  it('holds the class map sizes of the reviewed file', () => {
    const spec = need('nys');
    expect(Object.keys(spec.wholeLine?.classMap ?? {})).toHaveLength(20);
    expect(Object.keys(spec.utilitySide?.raiseOnly?.[0]?.classMap ?? {})).toHaveLength(160);
    expect(Object.keys(spec.homeSide?.raiseOnly?.[0]?.classMap ?? {})).toHaveLength(243);
  });

  it('declares the fields of Requirement 13.4', () => {
    const spec = need('nys');
    expect(spec.dialect).toBe('socrata');
    expect(spec.endpoint).toBe('https://health.data.ny.gov/resource/j63k-4n92.json');
    expect(spec.locality).toStrictEqual({ state: 'NY', stateFips: '36' });
    expect(spec.addressField).toBe('street_address');
    expect(spec.addressPattern).toBe('prefix');
    expect(spec.zipField).toBe('zip_code');
    expect(spec.timeoutMs).toBe(30000);
    expect(spec.groupTimeoutMs).toBe(120000);
    expect(spec.asOf).toStrictEqual({ kind: 'layer-edit' });
    expect(spec.wholeLine?.field).toBe('sl_category');
    expect(spec.utilitySide?.official).toBeUndefined();
    expect(spec.utilitySide?.raiseOnly).toHaveLength(1);
    expect(spec.utilitySide?.raiseOnly?.[0]?.field).toBe('current_public_side_sl');
    expect(spec.homeSide?.official).toBeUndefined();
    expect(spec.homeSide?.raiseOnly).toHaveLength(1);
    expect(spec.homeSide?.raiseOnly?.[0]?.field).toBe('customer_sl_material');
  });

  it('keys with a curly quote and the circled i read as they stand in the file', () => {
    const spec = need('nys');
    const curly = '1/2\u201D galvanized';
    const circled = 'Customer SL Material \u24D8';
    const utilMap = spec.utilitySide?.raiseOnly?.[0]?.classMap as ClassMap;
    const homeMap = spec.homeSide?.raiseOnly?.[0]?.classMap as ClassMap;
    expect(utilMap[curly]).toBe(GZ);
    expect(homeMap[circled]).toBe(UN);

    // On an unknown whole line, a galvanized raise-only part lifts the overall class.
    const lifted = classifyRecord(row({ sl_category: 'Unknown', current_public_side_sl: curly }), spec);
    expect(lifted.overall).toBe(GZ);
    expect(lifted.utilitySide).toMatchObject({ class: null, parts: [{ class: GZ }] });

    const unread = classifyRecord(row({ customer_sl_material: circled }), spec);
    expect(homePart(unread).parts[0]?.class).toBe(UN);
  });

  it('an unlisted raise-only value that differs from a listed key by a straight quote and names galvanized lifts an unknown base', () => {
    const spec = need('nys');
    const r = classifyRecord(
      row({ sl_category: 'Unknown', current_public_side_sl: '1/2" galvanized' }),
      spec,
    );
    expect(r.utilitySide).toMatchObject({ class: null, parts: [{ class: UN }] });
    expect(r.base).toBe(UN);
    expect(r.overall).toBe(GZ);
  });

  it('a missing class field reads unknown with the side blank', () => {
    const spec = need('nys');
    const r = classifyRecord({ sl_category: 'Non-Lead', current_public_side_sl: 'Copper' }, spec);
    const side = homePart(r);
    expect(side.class).toBeNull();
    expect(side.parts[0]).toMatchObject({ field: 'customer_sl_material', raw: null, class: UN });

    const none = classifyRecord({}, spec);
    expect(none.overall).toBe(UN);
    expect(none.utilitySide).toMatchObject({ class: null, parts: [{ class: UN }] });
    expect(none.homeSide).toMatchObject({ class: null, parts: [{ class: UN }] });
  });

  it('non-lead reads only from a whole listed key', () => {
    const spec = need('nys');
    expect(classifyRecord(row({}), spec).overall).toBe(NL);
    for (const value of ['Non-Lead x', 'xNon-Lead', 'Non-Lead\u200B', 'NON-LEAD', 'Copper pipe', 'Non']) {
      expect(classifyRecord(row({ sl_category: value }), spec).overall).toBe(UN);
    }
  });
});
