export { classify, classifyRecord, engineKeyFor, overallClass, SEVERITY_ORDER } from './classify.js';
export { census, CensusError } from './census.js';
export { lookup } from './lookup.js';
export { quoteLiteral } from './quote.js';
export { parseSpec, SpecError } from './spec.js';
export { detroitSpec, specs, specFor } from './specs.js';
export type { CensusErrorKind } from './census.js';
export type {
  Class,
  SourceSpec,
  Answer,
  NonAnswer,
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
