// Does not cover the behaviour of the exported functions. Other test files do that.
// It checks only that the single entry point exports the public value names and the new types.
import { describe, expect, it } from 'vitest';
import * as entry from '../src/index.js';
import type {
  CandidateDiagnostic,
  CensusDayRow,
  CheckResult,
  ClassifiedRecord,
  FieldsDayRow,
  GeoCodes,
  NonAnswerState,
  Point,
  RowReason,
  WaterSystem,
  MatchDiagnostics,
  MatchResult,
  Part,
  PartResult,
  RowVerdict,
  SideResult,
} from '../src/index.js';

// Compile-time check: these type exports must resolve from the entry point.
export type NewTypeExports = [Part, PartResult, SideResult, ClassifiedRecord, MatchResult];
export type RowVerdictExports = [RowVerdict, MatchDiagnostics, CandidateDiagnostic];

export type RouteTypeExports = [GeoCodes, Point, WaterSystem, NonAnswerState, CheckResult];
export type RowTypeExports = [CensusDayRow, FieldsDayRow, RowReason];

// Compile-time check: a Matched_Result carries the diagnostics, and each candidate holds one Row_Verdict.
type Matched = Extract<MatchResult, { state: 'matched' }>;
export type DiagnosticsOnMatched = Matched['diagnostics'] extends MatchDiagnostics ? true : never;
export type VerdictOnCandidate = CandidateDiagnostic['verdict'] extends RowVerdict ? true : never;

describe('entry point', () => {
  it('all six value names are exported and defined', () => {
    expect(entry.classify).toBeDefined();
    expect(entry.census).toBeDefined();
    expect(entry.lookup).toBeDefined();
    expect(entry.quoteLiteral).toBeDefined();
    expect(entry.detroitSpec).toBeDefined();
    expect(entry.classifyRecord).toBeDefined();

    expect(typeof entry.classify).toBe('function');
    expect(typeof entry.classifyRecord).toBe('function');
    expect(typeof entry.census).toBe('function');
    expect(typeof entry.lookup).toBe('function');
    expect(typeof entry.quoteLiteral).toBe('function');
    expect(typeof entry.detroitSpec).toBe('object');
    expect(entry.detroitSpec).not.toBeNull();
  });

  it('exports matchAddress, rowIdOf and rowPasses as functions', () => {
    expect(typeof entry.matchAddress).toBe('function');
    expect(typeof entry.rowIdOf).toBe('function');
    expect(typeof entry.rowPasses).toBe('function');
  });

  it('the new type exports add no value export', () => {
    expect(Object.keys(entry).sort()).toEqual(
      [
        'CENSUS_FAILURES',
        'CENSUS_TABLE',
        'CHECK_COUNT',
        'FINGERPRINT_SCHEME',
        'CensusError',
        'checkFields',
        'countDrops',
        'namesGalvanized',
        'namesLead',
        'FIELDS_TABLE',
        'MAX_FIELD_COUNT',
        'SEVERITY_ORDER',
        'SpecError',
        'candidatesFor',
        'census',
        'checkSample',
        'classify',
        'classifyRecord',
        'combine',
        'dayRows',
        'detroitSpec',
        'engineKeyFor',
        'epaSystemsAt',
        'fieldCoverage',
        'fieldFingerprint',
        'specFingerprint',
        'lookupAddress',
        'lookupAtMatch',
        'parseCensusLine',
        'parseFieldsLine',
        'parseStoredRow',
        'rowValues',
        'sourceAsOf',
        'lookup',
        'matchAddress',
        'overallClass',
        'parseSpec',
        'queryFieldList',
        'quoteLiteral',
        'rowIdOf',
        'rowPasses',
        'sameLine',
        'specFor',
        'specs',
        'startDeadline',
        'remaining',
        'stepLimit',
      ].sort(),
    );
  });

  it('exports sameLine as a function', () => {
    expect(typeof entry.sameLine).toBe('function');
  });

  it('exports specs and specFor with every registered source key', () => {
    expect(typeof entry.specFor).toBe('function');
    expect(entry.specs).toBeInstanceOf(Map);
    expect(entry.specs.size).toBeGreaterThan(0);
    for (const key of entry.specs.keys()) {
      expect(entry.specFor(key)?.key).toBe(key);
    }
    expect(entry.specFor('constructor')).toBeUndefined();
    expect(entry.specFor('nowhere')).toBeUndefined();
  });
});
