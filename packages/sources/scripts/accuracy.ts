import { randomInt as cryptoRandomInt } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { asciiUpper, rowAddress, splitMatched, type HomeKey } from '../src/address.js';
import { buildAnswer } from '../src/answer.js';
import { SEVERITY_ORDER, classifyRecord } from '../src/classify.js';
import { rowPasses } from '../src/confirm.js';
import type { RowVerdict } from '../src/confirm.js';
import type { FeedRow } from '../src/feed.js';
import { filterStyleFor, queryRowAt, queryRowById, querySampleSpace, rowIdOf } from '../src/feed.js';
import { geocode } from '../src/geocode.js';
import { matchAddress } from '../src/lookup.js';
import type { MatchResult } from '../src/lookup.js';
import { parseCount, sampleInput, selectIndices } from '../src/sample.js';
import type { Class, Deps, NonAnswerState, SourceSpec } from '../src/types.js';
import { specs } from '../src/specs.js';
import { buildSampleWhere } from '../src/where.js';
import { depsFromEnv } from './appToken.js';
import { asciiOnly } from './printable.js';
import { resolveSource } from './resolveSource.js';

export interface Io {
  out: (line: string) => void;
  err: (line: string) => void;
}

export type Outcome =
  | 'unresolved'
  | 'same-record'
  | 'wrong-record'
  | NonAnswerState
  | 'visitor-could-not-pick';

export type ClassComparison = 'same' | 'more-severe' | 'less-severe';

export type AddressShape =
  | 'number-missing-or-zero'
  | 'number-range'
  | 'fraction'
  | 'letter-after-number'
  | 'unit-word'
  | 'none-of-these';

export type DrawFailureReason = 'timeout' | 'transport-limit' | 'feed-error' | 'bad-shape';

export const DRAW_FAILURE_REASONS: readonly DrawFailureReason[] = [
  'timeout',
  'transport-limit',
  'feed-error',
  'bad-shape',
];

export type Route = 'direct' | 'confirmed' | 'picked';

export const ROUTES: readonly Route[] = ['direct', 'confirmed', 'picked'];

export type DrawnVerdict = RowVerdict | 'not-a-candidate';

export const DRAWN_VERDICTS: readonly DrawnVerdict[] = [
  'keep',
  'drop-town-differs',
  'drop-zip-differs',
  'drop-fraction-differs',
  'drop-geocodes-elsewhere',
  'unconfirmed-town-unusable',
  'unconfirmed-zip-unusable',
  'unconfirmed-address-unusable',
  'unconfirmed-geocoder-matches-not-one',
  'not-a-candidate',
];

export interface WrongRecordFields {
  route: Route;
  candidates: number;
  kept: number;
  unconfirmed: number;
  drawnInCandidates: boolean;
  drawnVerdict: DrawnVerdict;
  keptWithDrawnAddressText: number;
  drawnCityField: 'present' | 'blank' | 'none';
  drawnRowStillReadable: boolean;
  class: 'same' | 'answer-more-severe' | 'answer-less-severe';
}

// Fixed words and counts only. No address, Row_Id or raw value can reach this line (C40).
export function formatWrongRecordLine(fields: WrongRecordFields): string {
  return [
    'wrong-record:',
    `route=${fields.route}`,
    `candidates=${fields.candidates}`,
    `kept=${fields.kept}`,
    `unconfirmed=${fields.unconfirmed}`,
    `drawn-in-candidates=${fields.drawnInCandidates ? 'yes' : 'no'}`,
    `drawn-verdict=${fields.drawnVerdict}`,
    `kept-with-drawn-address-text=${fields.keptWithDrawnAddressText}`,
    `drawn-city-field=${fields.drawnCityField}`,
    `drawn-row-still-readable=${fields.drawnRowStillReadable ? 'yes' : 'no'}`,
    `class=${fields.class}`,
  ].join(' ');
}

export type FailReason =
  | 'wrong-record'
  | 'less-severe'
  | 'near-miss-matched'
  | 'more-severe-one-record';

export interface CityCounts {
  key: string;
  drawn: number;
  unresolved: number;
  answered: number;
  sameRecord: number;
  wrongRecord: number;
  wrongRecordByRoute: Record<Route, number>;
  wrongRecordByDrawnVerdict: Record<DrawnVerdict, number>;
  classSame: number;
  classMoreSevere: number;
  classMoreSevereMultiRecord: number;
  classLessSevere: number;
  nonAnswerCounts: Record<NonAnswerState, number>;
  visitorCouldNotPick: number;
  refusalShapes: Record<AddressShape, number>;
  choicesZipOrTownOnly: number;
  choicesStreetDiffer: number;
  startedAsConfirmAddress: number;
  startedAsMoreThanOneAddress: number;
  nearMissTried: number;
  nearMissMatched: number;
  nearMissShownForConfirmation: number;
  drawFailures: Record<DrawFailureReason, number>;
  drawFailuresTotal: number;
  medianMs: number;
  verdict: 'pass' | 'fail';
  failReason?: FailReason;
}

export const NON_ANSWER_STATES: readonly NonAnswerState[] = [
  'address-not-found',
  'more-than-one-address',
  'confirm-address',
  'no-exact-match',
  'could-not-confirm-unique-match',
  'source-unavailable',
];

export const ADDRESS_SHAPES: readonly AddressShape[] = [
  'number-missing-or-zero',
  'number-range',
  'fraction',
  'letter-after-number',
  'unit-word',
  'none-of-these',
];

export function emptyCounts(key: string): CityCounts {
  return {
    key,
    drawn: 0,
    unresolved: 0,
    answered: 0,
    sameRecord: 0,
    wrongRecord: 0,
    wrongRecordByRoute: Object.fromEntries(ROUTES.map((r) => [r, 0])) as Record<Route, number>,
    wrongRecordByDrawnVerdict: Object.fromEntries(DRAWN_VERDICTS.map((v) => [v, 0])) as Record<DrawnVerdict, number>,
    classSame: 0,
    classMoreSevere: 0,
    classMoreSevereMultiRecord: 0,
    classLessSevere: 0,
    nonAnswerCounts: Object.fromEntries(NON_ANSWER_STATES.map((s) => [s, 0])) as Record<NonAnswerState, number>,
    visitorCouldNotPick: 0,
    refusalShapes: Object.fromEntries(ADDRESS_SHAPES.map((s) => [s, 0])) as Record<AddressShape, number>,
    choicesZipOrTownOnly: 0,
    choicesStreetDiffer: 0,
    startedAsConfirmAddress: 0,
    startedAsMoreThanOneAddress: 0,
    nearMissTried: 0,
    nearMissMatched: 0,
    nearMissShownForConfirmation: 0,
    drawFailures: Object.fromEntries(DRAW_FAILURE_REASONS.map((r) => [r, 0])) as Record<DrawFailureReason, number>,
    drawFailuresTotal: 0,
    medianMs: 0,
    verdict: 'pass',
  };
}

// The class that the matcher's answer carries, set against the class of the drawn row alone.
// A lower index in SEVERITY_ORDER is more severe, so no second ranking is written here.
export function compareClasses(ours: Class, own: Class): ClassComparison {
  const a = SEVERITY_ORDER.indexOf(ours);
  const b = SEVERITY_ORDER.indexOf(own);
  if (a === b) return 'same';
  return a < b ? 'more-severe' : 'less-severe';
}

// One record cannot disagree with itself, so a more severe answer from a single record is a classifier
// bug and fails the city. A refusal, a pick failure or an unresolved row never fails a city.
export function verdictFor(counts: CityCounts): { verdict: 'pass' | 'fail'; failReason?: FailReason } {
  if (counts.wrongRecord > 0) return { verdict: 'fail', failReason: 'wrong-record' };
  if (counts.classLessSevere > 0) return { verdict: 'fail', failReason: 'less-severe' };
  if (counts.nearMissMatched > 0) return { verdict: 'fail', failReason: 'near-miss-matched' };
  if (counts.classMoreSevere - counts.classMoreSevereMultiRecord > 0) {
    return { verdict: 'fail', failReason: 'more-severe-one-record' };
  }
  return { verdict: 'pass' };
}

export function withVerdict(counts: CityCounts): CityCounts {
  const { failReason: _drop, ...rest } = counts;
  const result = verdictFor(counts);
  return result.failReason === undefined ? { ...rest, verdict: 'pass' } : { ...rest, ...result };
}

const LEADING_NUMBER = /^(\d+)\s+(\S.*)$/;
const DIRECTIONAL_SWAP: Readonly<Record<string, string>> = { N: 'S', S: 'N', E: 'W', W: 'E' };
const SUFFIXES: ReadonlySet<string> = new Set([
  'ST', 'STREET', 'AVE', 'AV', 'AVENUE', 'RD', 'ROAD', 'DR', 'DRIVE', 'LN', 'LANE', 'BLVD', 'BOULEVARD',
  'CT', 'COURT', 'PL', 'PLACE', 'WAY', 'TER', 'TERRACE', 'CIR', 'CIRCLE', 'PKWY', 'PARKWAY', 'HWY', 'TRL',
]);

// Builds up to five altered addresses in the fixed order of Requirement 7.2. A form that cannot be built
// from this address is left out, so it is never counted as tried.
export function buildNearMissForms(address: string): string[] {
  const split = LEADING_NUMBER.exec(address.trim());
  if (split === null) return [];
  const digits = split[1] as string;
  const street = split[2] as string;
  if (/^\d+\/\d+/.test(street)) return [];
  const forms: string[] = [];
  const plusTwo = Number(digits) + 2;
  if (Number.isInteger(plusTwo) && plusTwo < 1e15) forms.push(`${plusTwo} ${street}`);
  forms.push(`${digits}A ${street}`);
  forms.push(`${digits} 1/2 ${street}`);

  const words = street.split(/\s+/);
  const first = asciiUpper(words[0] as string);
  const swapped = DIRECTIONAL_SWAP[first];
  if (swapped !== undefined && words.length > 1) {
    forms.push(`${digits} ${[swapped, ...words.slice(1)].join(' ')}`);
  } else if (swapped === undefined) {
    forms.push(`${digits} N ${street}`);
  }

  const last = asciiUpper(words[words.length - 1] as string);
  if (words.length > 1 && SUFFIXES.has(last)) {
    const replacement = last === 'ST' || last === 'STREET' ? 'AVE' : 'ST';
    forms.push(`${digits} ${[...words.slice(0, -1), replacement].join(' ')}`);
  }
  return forms;
}

// First match wins, in the order of Requirement 8.2.
export function classifyShape(address: string): AddressShape {
  const text = address.trim();
  const leading = /^\d+/.exec(text);
  if (leading === null || /^0+$/.test(leading[0])) return 'number-missing-or-zero';
  if (/^\d+\s*-\s*\d+/.test(text)) return 'number-range';
  if (/\d+\/\d+/.test(text)) return 'fraction';
  if (/^\d+[A-Za-z]/.test(text)) return 'letter-after-number';
  if (/\b(APT|UNIT|STE|REAR|BLDG)\b/i.test(text) || text.includes('#')) return 'unit-word';
  return 'none-of-these';
}

function streetPart(choice: string): string {
  const comma = choice.indexOf(',');
  return comma === -1 ? choice : choice.slice(0, comma);
}

// True when the Choices share one street part and are still distinct strings, so only ZIP or town differs.
export function choicesDifferOnlyByLocality(choices: readonly string[]): boolean {
  if (choices.length < 2) return false;
  const first = streetPart(choices[0] as string);
  if (!choices.every((choice) => streetPart(choice) === first)) return false;
  return new Set(choices).size >= 2;
}

function refusedTotal(counts: CityCounts): number {
  return NON_ANSWER_STATES.reduce((sum, state) => sum + counts.nonAnswerCounts[state], 0);
}

function verdictText(counts: CityCounts): string {
  return counts.verdict === 'pass' ? 'pass' : `fail ${counts.failReason ?? ''}`.trimEnd();
}

function countLines(label: string, counts: CityCounts): string[] {
  const lines: string[] = [
    `${label} drawn ${counts.drawn}`,
    `${label} unresolved ${counts.unresolved}`,
    `${label} answered ${counts.answered}`,
    `${label} same-record ${counts.sameRecord}`,
    `${label} wrong-record ${counts.wrongRecord}`,
    `${label} class same ${counts.classSame}`,
    `${label} class more-severe ${counts.classMoreSevere}`,
    `${label} class more-severe multi-record ${counts.classMoreSevereMultiRecord}`,
    `${label} class less-severe ${counts.classLessSevere}`,
  ];
  for (const state of NON_ANSWER_STATES) lines.push(`${label} ${state} ${counts.nonAnswerCounts[state]}`);
  lines.push(`${label} visitor-could-not-pick ${counts.visitorCouldNotPick}`);
  for (const shape of ADDRESS_SHAPES) lines.push(`${label} refusal ${shape} ${counts.refusalShapes[shape]}`);
  lines.push(
    `${label} choices zip-or-town-only ${counts.choicesZipOrTownOnly}`,
    `${label} choices street-differ ${counts.choicesStreetDiffer}`,
    `${label} started as confirm-address ${counts.startedAsConfirmAddress}`,
    `${label} started as more-than-one-address ${counts.startedAsMoreThanOneAddress}`,
    `${label} near-miss tried ${counts.nearMissTried}`,
    `${label} near-miss-matched ${counts.nearMissMatched}`,
    `${label} near-miss shown for confirmation ${counts.nearMissShownForConfirmation}`,
  );
  for (const reason of DRAW_FAILURE_REASONS) lines.push(`${label} draws failed ${reason} ${counts.drawFailures[reason]}`);
  lines.push(`${label} draws failed ${counts.drawFailuresTotal}`, `${label} median ms ${counts.medianMs}`);
  return lines;
}

export function formatCityReport(counts: CityCounts): string[] {
  return [...countLines(counts.key, counts), `${counts.key} accuracy: ${verdictText(counts)}`];
}

// Whole milliseconds, for an odd count as well: a lookup time is a fraction of a millisecond.
export function median(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return Math.round(
    sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2,
  );
}

// Counts add up across cities. Per-lookup times are not kept, so the total time is the median of the
// city medians. The total verdict is a plain pass or fail with no reason (Requirement 10.3).
export function totalCounts(cities: readonly CityCounts[]): CityCounts {
  const total = emptyCounts('total');
  for (const city of cities) {
    total.drawn += city.drawn;
    total.unresolved += city.unresolved;
    total.answered += city.answered;
    total.sameRecord += city.sameRecord;
    total.wrongRecord += city.wrongRecord;
    for (const route of ROUTES) total.wrongRecordByRoute[route] += city.wrongRecordByRoute[route];
    for (const word of DRAWN_VERDICTS) total.wrongRecordByDrawnVerdict[word] += city.wrongRecordByDrawnVerdict[word];
    total.classSame += city.classSame;
    total.classMoreSevere += city.classMoreSevere;
    total.classMoreSevereMultiRecord += city.classMoreSevereMultiRecord;
    total.classLessSevere += city.classLessSevere;
    for (const state of NON_ANSWER_STATES) total.nonAnswerCounts[state] += city.nonAnswerCounts[state];
    total.visitorCouldNotPick += city.visitorCouldNotPick;
    for (const shape of ADDRESS_SHAPES) total.refusalShapes[shape] += city.refusalShapes[shape];
    total.choicesZipOrTownOnly += city.choicesZipOrTownOnly;
    total.choicesStreetDiffer += city.choicesStreetDiffer;
    total.startedAsConfirmAddress += city.startedAsConfirmAddress;
    total.startedAsMoreThanOneAddress += city.startedAsMoreThanOneAddress;
    total.nearMissTried += city.nearMissTried;
    total.nearMissMatched += city.nearMissMatched;
    total.nearMissShownForConfirmation += city.nearMissShownForConfirmation;
    for (const reason of DRAW_FAILURE_REASONS) total.drawFailures[reason] += city.drawFailures[reason];
    total.drawFailuresTotal += city.drawFailuresTotal;
  }
  total.medianMs = median(cities.map((city) => city.medianMs));
  total.verdict = cities.every((city) => city.verdict === 'pass') ? 'pass' : 'fail';
  return total;
}

export function formatTotalReport(cities: readonly CityCounts[]): string[] {
  const total = totalCounts(cities);
  return [...countLines('total', total), `total accuracy: ${total.verdict}`];
}

const MD_HEAD = [
  'City', 'Drawn', 'Unresolved', 'Answered', 'Same record', 'Wrong record', 'Class same', 'More severe',
  'More severe (multi-record)', 'Less severe', 'Refused', 'Visitor could not pick',
  'Started as confirm-address', 'Started as more-than-one-address', 'Near-miss tried',
  'Near-miss matched', 'Near-miss shown for confirmation', 'Draws failed', 'Median ms', 'Verdict',
];

function tableCells(label: string, counts: CityCounts, verdict: string): string[] {
  return [
    label,
    counts.drawn,
    counts.unresolved,
    counts.answered,
    counts.sameRecord,
    counts.wrongRecord,
    counts.classSame,
    counts.classMoreSevere,
    counts.classMoreSevereMultiRecord,
    counts.classLessSevere,
    refusedTotal(counts),
    counts.visitorCouldNotPick,
    counts.startedAsConfirmAddress,
    counts.startedAsMoreThanOneAddress,
    counts.nearMissTried,
    counts.nearMissMatched,
    counts.nearMissShownForConfirmation,
    counts.drawFailuresTotal,
    counts.medianMs,
    verdict,
  ].map(String);
}

const row = (cells: readonly string[]): string => `| ${cells.join(' | ')} |`;

// Read at run time so the written files never carry a stale copy of the version.
export function engineVersion(packageJsonPath: string = fileURLToPath(new URL('../package.json', import.meta.url))): string {
  return (JSON.parse(readFileSync(packageJsonPath, 'utf8')) as { version: string }).version;
}

export function accuracyCommand(rowsPerCity: number): string {
  return `npm run accuracy -- --all ${rowsPerCity} --write`;
}

export function formatAccuracyMarkdown(
  cities: readonly CityCounts[],
  runAt: string,
  rowsPerCity: number,
  version: string,
): string {
  const total = totalCounts(cities);
  const lines = [
    '# Accuracy',
    '',
    `Run: ${runAt}`,
    `Engine version: ${version}`,
    `Command: ${accuracyCommand(rowsPerCity)}`,
    `Rows per city: ${rowsPerCity}`,
    '',
    row(MD_HEAD),
    row(MD_HEAD.map(() => '---')),
    ...cities.map((city) => row(tableCells(city.key, city, verdictText(city)))),
    row(tableCells('**Total**', total, total.verdict)),
    '',
    '## What these numbers mean',
    '',
    '- **Same record**: the matcher found the very record the accuracy check drew, by its own row id.',
    '- **Wrong record**: the matcher found a record, but not the one that was drawn.',
    '- **Near-miss**: a slightly altered address (a changed house number, an added letter, a swapped direction or suffix) that the matcher still matched to the drawn record. That is a failure: a typo must never land on the drawn home\'s record. An altered address that matches a different real home is that home\'s own answer, and is fine. Only an altered address that matched the drawn record is counted as a near-miss.',
    '- **Near-miss shown for confirmation**: a slightly altered address that the matcher did not answer for, and instead showed the geocoder\'s line to confirm. That is the expected result and never fails a city.',
    '- **Started as confirm-address** and **started as more-than-one-address**: rows whose first lookup asked the visitor to confirm one line, or to pick from several. They are counts only and never fail a city.',
    '- **Refused** (a non-answer, or a visitor who could not pick a choice) is the correct outcome when an address cannot be matched with certainty. Refusing is not a failure, and this report never marks a city failed for refusing.',
    '- When a typed address does not exist, the geocoder may suggest the nearest real one. We show it and ask the visitor to confirm, and never answer for it on our own.',
    '- A draw the city\'s server did not return in time is skipped and counted; it says nothing about matching.',
    '- This measures whether the matcher finds the right record and the right class. It is not a water test, and a record is not a test result.',
    '',
  ];
  return lines.join('\n');
}

export function formatAccuracyJson(
  cities: readonly CityCounts[],
  runAt: string,
  rowsPerCity: number,
  version: string,
): string {
  const total = totalCounts(cities);
  const body = {
    run: runAt,
    version,
    command: accuracyCommand(rowsPerCity),
    rowsPerCity,
    cities,
    total,
    verdict: total.verdict,
  };
  return `${JSON.stringify(body, null, 2)}\n`;
}

// The reason is a fixed code. Nothing from a Feed row or a URL may ever be placed in it (C40).
export class AccuracyError extends Error {
  readonly kind: string;
  // Counts only, so an unfinished city can still print why its draws failed.
  readonly drawFailures: Readonly<Record<DrawFailureReason, number>>;
  readonly drawFailuresTotal: number;
  constructor(kind: string, drawFailures?: Readonly<Record<DrawFailureReason, number>>, drawFailuresTotal = 0) {
    super(kind);
    this.name = 'AccuracyError';
    this.kind = kind;
    this.drawFailures = { ...(drawFailures ?? emptyCounts('').drawFailures) };
    this.drawFailuresTotal = drawFailuresTotal;
  }
}

const NEAR_MISS_ROWS = 10;
const PROGRESS_EVERY = 10;

interface Resolved {
  outcome: Outcome;
  matchedAddress: string;
  kept: readonly FeedRow[];
  // True when the first matcher result was a Choices_Result.
  choices: readonly string[] | null;
  // The state of the first Matcher result when it asked the visitor to confirm or pick, before any pick.
  started: 'confirm-address' | 'more-than-one-address' | null;
  // The whole Matched_Result of the judged lookup and how it was reached. Null when nothing matched.
  matched: MatchedResult | null;
  route: Route | null;
}

type MatchedResult = Extract<MatchResult, { state: 'matched' }>;

function holdsRow(kept: readonly FeedRow[], rowId: string): boolean {
  return kept.some((candidate) => rowIdOf(candidate) === rowId);
}

function settle(
  result: MatchResult,
  rowId: string,
  route: Route,
): Pick<Resolved, 'outcome' | 'matchedAddress' | 'kept' | 'matched' | 'route'> {
  if (result.state === 'matched') {
    return {
      outcome: holdsRow(result.kept, rowId) ? 'same-record' : 'wrong-record',
      matchedAddress: result.matchedAddress,
      kept: result.kept,
      matched: result,
      route,
    };
  }
  return { outcome: result.state, matchedAddress: '', kept: [], matched: null, route: null };
}

// One extra Geocoder call per Choice. The Choice's own match gives the town and ZIP a visitor would have.
async function choiceLocality(choice: string, deps: Deps): Promise<Pick<HomeKey, 'town' | 'zip' | 'suffix'> | null> {
  const reply = await geocode(choice, deps);
  if (!reply.ok || reply.matches.length !== 1) return null;
  const home = splitMatched(reply.matches[0] as NonNullable<(typeof reply.matches)[number]>);
  return home === null ? null : { town: home.town, zip: home.zip, suffix: home.suffix };
}

// A visitor who knows their own home keeps the Choices that the drawn row passes. Nothing is taken by position.
async function resolveRow(spec: SourceSpec, row: FeedRow, rowId: string, typed: string, deps: Deps): Promise<Resolved> {
  const first = await matchAddress(spec, typed, deps);
  if (first.state !== 'more-than-one-address' && first.state !== 'confirm-address') {
    return { ...settle(first, rowId, 'direct'), choices: null, started: null };
  }

  // A Confirm_Result is a list of one Choice. The locality split of the report reads a Choices_Result only.
  const choices = first.choices;
  const started = first.state;
  const reported = first.state === 'more-than-one-address' ? choices : null;
  const none = { matchedAddress: '', kept: [] as FeedRow[], choices: reported, started, matched: null, route: null };
  if (spec.zipField === undefined && spec.locality.city === undefined) {
    return { outcome: 'visitor-could-not-pick', ...none };
  }

  const keptChoices: string[] = [];
  try {
    for (const choice of choices) {
      const locality = await choiceLocality(choice, deps);
      if (locality === null) continue;
      if ((await rowPasses(spec, row, locality, choice, deps)) === 'keep') keptChoices.push(choice);
    }
  } catch {
    return { outcome: 'source-unavailable', ...none };
  }
  if (keptChoices.length !== 1) return { outcome: 'visitor-could-not-pick', ...none };

  const second = await matchAddress(spec, keptChoices[0] as string, deps);
  return { ...settle(second, rowId, started === 'confirm-address' ? 'confirmed' : 'picked'), choices: reported, started };
}

function compareAnswer(
  spec: SourceSpec,
  resolved: Resolved,
  own: Class,
): { comparison: ClassComparison; multi: boolean } | null {
  try {
    const answer = buildAnswer(spec, resolved.matchedAddress, resolved.kept);
    return { comparison: compareClasses(answer.class, own), multi: resolved.kept.length > 1 };
  } catch {
    return null;
  }
}

const upperTrim = (text: string): string => asciiUpper(text.trim());

// Every field comes from the Matched_Result's diagnostics, plus one bounded read of the drawn row by its
// own id. A failed read gives `no` and nothing else. No address, Row_Id or raw value is kept (C40).
export async function buildWrongRecordLine(
  spec: SourceSpec,
  row: FeedRow,
  rowId: string,
  matched: MatchedResult,
  route: Route,
  own: Class,
  deps: Deps,
): Promise<{ line: string; drawnVerdict: DrawnVerdict }> {
  const diag = matched.diagnostics;
  const drawn = diag.candidates.find((candidate) => candidate.rowId === rowId);
  const drawnVerdict: DrawnVerdict = drawn === undefined ? 'not-a-candidate' : drawn.verdict;

  const ownText = upperTrim(rowAddress(spec, row) ?? '');
  const keptWithDrawnAddressText = matched.kept.filter(
    (kept) => upperTrim(rowAddress(spec, kept) ?? '') === ownText,
  ).length;

  const cityField = spec.cityField;
  let drawnCityField: WrongRecordFields['drawnCityField'] = 'none';
  if (cityField !== undefined) {
    const value = row[cityField];
    drawnCityField = typeof value === 'string' && value.trim() !== '' ? 'present' : 'blank';
  }

  let drawnRowStillReadable = false;
  try {
    drawnRowStillReadable = (await queryRowById(spec, rowId, deps)).kind === 'row';
  } catch {
    drawnRowStillReadable = false;
  }

  let comparison: WrongRecordFields['class'] = 'same';
  try {
    const result = compareClasses(buildAnswer(spec, matched.matchedAddress, matched.kept).class, own);
    comparison = result === 'same' ? 'same' : result === 'more-severe' ? 'answer-more-severe' : 'answer-less-severe';
  } catch {
    comparison = 'same';
  }

  const line = formatWrongRecordLine({
    route,
    candidates: diag.candidateCount,
    kept: diag.keptCount,
    unconfirmed: diag.unconfirmedCount,
    drawnInCandidates: drawn !== undefined,
    drawnVerdict,
    keptWithDrawnAddressText,
    drawnCityField,
    drawnRowStillReadable,
    class: comparison,
  });
  return { line, drawnVerdict };
}

async function nearMissCheck(
  spec: SourceSpec,
  address: string,
  zip: string | null,
  rowId: string,
  counts: CityCounts,
  deps: Deps,
): Promise<void> {
  for (const form of buildNearMissForms(address)) {
    const typed = sampleInput(spec, { address: form, zip });
    if (typed === null) continue;
    const result = await matchAddress(spec, typed, deps);
    counts.nearMissTried += 1;
    if (result.state === 'matched' && holdsRow(result.kept, rowId)) counts.nearMissMatched += 1;
    else if (result.state === 'confirm-address' || result.state === 'more-than-one-address') {
      counts.nearMissShownForConfirmation += 1;
    }
  }
}

// A city whose server fails more draws than this has not been measured, so it is not given a verdict.
export function failedDrawCap(count: number): number {
  return Math.max(3, Math.ceil(count * 0.1));
}

function drawFailure(row: { kind: string; reason?: string }): AccuracyError {
  if (row.kind === 'failed' && row.reason !== undefined) return new AccuracyError(row.reason);
  return new AccuracyError('feed-error');
}

// Draws one row and one lookup at a time. The address, Row_Id and raw values stay in local variables of one
// iteration and reach no output (C40). Progress lines hold the city key and counts only.
export async function runAccuracy(
  spec: SourceSpec,
  count: number,
  deps: Deps = {},
  onProgress?: (line: string) => void,
  onLine?: (line: string) => void,
): Promise<CityCounts> {
  if (buildSampleWhere(spec, filterStyleFor(spec)) === null) throw new AccuracyError('bad-spec');

  const space = await querySampleSpace(spec, deps);
  if (space.kind !== 'space') throw drawFailure(space);

  const indices = selectIndices(space.size, count, deps.randomInt ?? cryptoRandomInt);
  const counts = emptyCounts(spec.key);
  const elapsed: number[] = [];
  let nearMissChecked = 0;

  for (const index of indices) {
    const drawn = await queryRowAt(spec, index, deps, space);
    if (drawn.kind === 'none') continue;
    if (drawn.kind === 'failed' || drawn.kind === 'error') {
      counts.drawFailures[drawn.kind === 'failed' ? drawn.reason : 'feed-error'] += 1;
      counts.drawFailuresTotal += 1;
      if (counts.drawFailuresTotal > failedDrawCap(count)) {
        throw new AccuracyError('too-many-failed-draws', counts.drawFailures, counts.drawFailuresTotal);
      }
      continue;
    }

    counts.drawn += 1;
    if (counts.drawn % PROGRESS_EVERY === 0) onProgress?.(`${spec.key} ${counts.drawn}/${count}`);
    if (drawn.kind === 'unresolved') {
      counts.unresolved += 1;
      continue;
    }

    const row = drawn.row;
    const address = rowAddress(spec, row);
    const rowId = rowIdOf(row);
    const zipValue = spec.zipField === undefined ? undefined : row[spec.zipField];
    const zip = typeof zipValue === 'string' ? zipValue : null;
    const typed = address === null || rowId === null ? null : sampleInput(spec, { address, zip });
    let own: Class | null = null;
    try {
      own = classifyRecord(row, spec).overall;
    } catch {
      own = null;
    }
    if (typed === null || address === null || rowId === null || own === null) {
      counts.unresolved += 1;
      continue;
    }

    const started = performance.now();
    const resolved = await resolveRow(spec, row, rowId, typed, deps);
    elapsed.push(performance.now() - started);

    if (resolved.started === 'confirm-address') counts.startedAsConfirmAddress += 1;
    else if (resolved.started === 'more-than-one-address') counts.startedAsMoreThanOneAddress += 1;

    if (resolved.choices !== null) {
      if (choicesDifferOnlyByLocality(resolved.choices)) counts.choicesZipOrTownOnly += 1;
      else counts.choicesStreetDiffer += 1;
    }

    let outcome = resolved.outcome;
    let comparison: ReturnType<typeof compareAnswer> = null;
    if (outcome === 'same-record') {
      comparison = compareAnswer(spec, resolved, own);
      // An answer that cannot be built is a failure to answer, never a class (C3).
      if (comparison === null) outcome = 'source-unavailable';
    }

    if (outcome === 'same-record' && comparison !== null) {
      counts.sameRecord += 1;
      counts.answered += 1;
      if (comparison.comparison === 'same') counts.classSame += 1;
      else if (comparison.comparison === 'less-severe') counts.classLessSevere += 1;
      else {
        counts.classMoreSevere += 1;
        if (comparison.multi) counts.classMoreSevereMultiRecord += 1;
      }
    } else if (outcome === 'wrong-record') {
      counts.wrongRecord += 1;
      counts.answered += 1;
      if (resolved.matched !== null && resolved.route !== null) {
        const built = await buildWrongRecordLine(spec, row, rowId, resolved.matched, resolved.route, own, deps);
        counts.wrongRecordByRoute[resolved.route] += 1;
        counts.wrongRecordByDrawnVerdict[built.drawnVerdict] += 1;
        onLine?.(built.line);
      }
    } else if (outcome !== 'unresolved') {
      if (outcome === 'visitor-could-not-pick') counts.visitorCouldNotPick += 1;
      else counts.nonAnswerCounts[outcome as NonAnswerState] += 1;
      counts.refusalShapes[classifyShape(address)] += 1;
    }

    if (outcome === 'same-record' && nearMissChecked < NEAR_MISS_ROWS) {
      if (nearMissChecked === 0) onProgress?.(`${spec.key} near-miss checks starting`);
      nearMissChecked += 1;
      await nearMissCheck(spec, address, zip, rowId, counts, deps);
    }
  }

  counts.medianMs = median(elapsed);
  return withVerdict(counts);
}

const USAGE =
  'usage: npm run accuracy -- <source> <count 1-100> | npm run accuracy -- --all <count 1-100> [--write]';

// The compiled script sits one folder deeper than the source, so the root is found by its workspaces field.
function repoDocsDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let step = 0; step < 6; step += 1) {
    const manifest = join(dir, 'package.json');
    if (existsSync(manifest) && 'workspaces' in (JSON.parse(readFileSync(manifest, 'utf8')) as object)) {
      return join(dir, 'docs');
    }
    dir = dirname(dir);
  }
  throw new AccuracyError('write-failed');
}

// Both files are written under temporary names first, so a failed write never leaves half a file in place.
function writeReports(docsDir: string, files: readonly { name: string; text: string }[]): void {
  const temps: string[] = [];
  try {
    mkdirSync(docsDir, { recursive: true });
    for (const file of files) {
      const temp = join(docsDir, `${file.name}.tmp`);
      temps.push(temp);
      writeFileSync(temp, file.text, 'utf8');
    }
    files.forEach((file, i) => renameSync(temps[i] as string, join(docsDir, file.name)));
  } catch (error) {
    for (const temp of temps) rmSync(temp, { force: true });
    throw error;
  }
}

// Prints only fixed failure kinds. A message, stack or URL could carry a Feed address (C40).
async function runCity(
  spec: SourceSpec,
  count: number,
  deps: Deps,
  io: Io,
  withKey = false,
): Promise<CityCounts | null> {
  try {
    // The wrong-record line is fixed words and counts today. The escape keeps it so if a field is ever added.
    const counts = await runAccuracy(spec, count, deps, io.err, (line) => io.out(asciiOnly(line)));
    for (const line of formatCityReport(counts)) io.out(line);
    return counts;
  } catch (error) {
    const reason = error instanceof AccuracyError ? error.kind : 'unexpected';
    const failed = error instanceof AccuracyError ? error : new AccuracyError(reason);
    for (const word of DRAW_FAILURE_REASONS) io.out(`${spec.key} draws failed ${word} ${failed.drawFailures[word]}`);
    io.out(`${spec.key} draws failed ${failed.drawFailuresTotal}`);
    io.err(withKey ? `${spec.key} error: ${reason}` : `error: ${reason}`);
    return null;
  }
}

export async function main(
  argv: readonly string[],
  io: Io,
  deps: Deps = {},
  docsDir?: string,
): Promise<number> {
  if (argv[0] === '--all') {
    const write = argv.length === 3 && argv[2] === '--write';
    const count = argv.length === 2 || write ? parseCount(argv[1] as string) : null;
    if (count === null) {
      io.err(USAGE);
      return 2;
    }
    const finished: CityCounts[] = [];
    let unfinished = 0;
    for (const spec of specs.values()) {
      const counts = await runCity(spec, count, deps, io, true);
      if (counts === null) unfinished += 1;
      else finished.push(counts);
    }
    const total = formatTotalReport(finished);
    if (unfinished > 0) total[total.length - 1] = 'total accuracy: fail';
    for (const line of total) io.out(line);
    if (write && unfinished === 0) {
      const runAt = new Date().toISOString();
      const version = engineVersion();
      try {
        writeReports(docsDir ?? repoDocsDir(), [
          { name: 'accuracy.md', text: formatAccuracyMarkdown(finished, runAt, count, version) },
          { name: 'accuracy.json', text: formatAccuracyJson(finished, runAt, count, version) },
        ]);
      } catch {
        io.err('error: write-failed');
        return 1;
      }
    }
    return unfinished === 0 && finished.every((city) => city.verdict === 'pass') ? 0 : 1;
  }

  const count = argv.length === 2 ? parseCount(argv[1] as string) : null;
  if (count === null || argv[0]?.startsWith('--') === true) {
    io.err(USAGE);
    return 2;
  }
  const spec = resolveSource(argv[0]);
  if (spec === 'unknown-source') {
    io.err('error: unknown-source');
    return 1;
  }
  const counts = await runCity(spec, count, deps, io);
  return counts !== null && counts.verdict === 'pass' ? 0 : 1;
}

function isEntryPoint(): boolean {
  const entry = process.argv[1];
  if (entry === undefined) return false;
  try {
    return realpathSync(entry) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntryPoint()) {
  process.exitCode = await main(process.argv.slice(2), {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  }, depsFromEnv(process.env));
}
