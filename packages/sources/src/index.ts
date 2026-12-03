export { classify, classifyRecord, engineKeyFor, overallClass, SEVERITY_ORDER } from './classify.js';
export { census, CensusError } from './census.js';
export { lookup, matchAddress } from './lookup.js';
export type { MatchResult, MatchDiagnostics, CandidateDiagnostic } from './lookup.js';
export { lookupAddress, lookupAtMatch, candidatesFor, combine, checkFields } from './route.js';
export type { LookupAddressInput, LookupAddressOptions } from './route.js';
export { epaSystemsAt } from './epa.js';
export { checkSample, CHECK_COUNT } from './sample.js';
export type { CheckPart, CheckRow, CheckResult, CheckFailure } from './sample.js';
export { sourceAsOf } from './asof.js';
export { startDeadline, remaining, stepLimit } from './deadline.js';
export type { Deadline } from './deadline.js';
export {
  parseCensusLine,
  parseFieldsLine,
  dayRows,
  parseStoredRow,
  rowValues,
  CENSUS_TABLE,
  FIELDS_TABLE,
  CENSUS_FAILURES,
} from './censusRow.js';
export type {
  RowReason,
  CensusFailure,
  CensusStatus,
  FieldsStatus,
  CensusDayRow,
  FieldsDayRow,
} from './censusRow.js';
export { sameLine } from './address.js';
export {
  rowIdOf,
  queryFieldList,
  fieldFingerprint,
  fieldCoverage,
  specFingerprint,
  MAX_FIELD_COUNT,
  FINGERPRINT_SCHEME,
} from './feed.js';
export { namesLead, namesGalvanized } from './leadWord.js';
export { countDrops } from './countDrops.js';
export type { CountDrop, CountFall, CountDayInput } from './countDrops.js';
export type { FieldInfo, FieldListOutcome } from './feed.js';
export { rowPasses } from './confirm.js';
export type { RowVerdict } from './confirm.js';
export { quoteLiteral } from './quote.js';
export { parseSpec, SpecError } from './spec.js';
export { detroitSpec, specs, specFor } from './specs.js';
export type { CensusErrorKind } from './census.js';
export type {
  Class,
  SourceSpec,
  Answer,
  NonAnswer,
  NonAnswerState,
  GeoCodes,
  GeocoderMatch,
  Point,
  WaterSystem,
  LookupResult,
  Census,
  CensusBasis,
  Part,
  Side,
  AsOf,
  AsOfSpec,
  AddressPattern,
  PartResult,
  SideRecord,
  SideResult,
  ClassifiedRecord,
} from './types.js';
