// A field-list reply for a fixture Spec, and the hash that matches it. The hash is computed here with
// the engine's own fingerprint, never typed, so a fixture lookup passes the field check on purpose.
// It says nothing about a real city's columns. Real shapes are covered by the replay and fingerprint tests.
import * as arcgis from '../../src/dialects/arcgis.js';
import * as ckan from '../../src/dialects/ckan.js';
import * as socrata from '../../src/dialects/socrata.js';
import { fieldFingerprint, fingerprintFields, type FieldInfo } from '../../src/feed.js';
import type { SourceSpec } from '../../src/types.js';
import type { Route, Scripted } from './fakeFetch.js';

const TYPE = 'text';

function stubFields(spec: SourceSpec): FieldInfo[] {
  return fingerprintFields(spec).map((name) => ({ name, type: TYPE }));
}

/** The Spec with a fieldsHash that equals the hash of the stub list. */
export function liveSpec(spec: SourceSpec): SourceSpec {
  return { ...spec, fieldsHash: fieldFingerprint(stubFields(spec)) };
}

function hrefOf(url: string): string {
  return new URL(url).href;
}

function fieldListUrls(spec: SourceSpec): string[] {
  const dialect = spec.dialect === 'ckan' ? ckan : spec.dialect === 'socrata' ? socrata : arcgis;
  const named = dialect.fieldListUrl(spec);
  return (typeof named === 'string' ? [named] : [...named]).map(hrefOf);
}

/** The field-list reply for one metadata URL of the Spec. A joined CKAN Spec has two, indexed 0 and 1. */
export function fieldListBody(spec: SourceSpec, which = 0): Record<string, unknown> {
  const fields = stubFields(spec);
  if (spec.dialect === 'socrata') {
    return { columns: fields.map((f) => ({ fieldName: f.name, dataTypeName: f.type })) };
  }
  if (spec.dialect === 'ckan') {
    const joined = spec.addressTable !== undefined;
    const prefix = joined ? (which === 0 ? 'l.' : 'a.') : '';
    const mine = fields.filter((f) => (joined ? f.name.startsWith(prefix) : true));
    return {
      success: true,
      result: { fields: mine.map((f) => ({ id: f.name.slice(prefix.length), type: f.type })) },
    };
  }
  return { fields: fields.map((f) => ({ name: f.name, type: f.type })) };
}

/** Serves the stub list at the field-list URL of `spec` and sends every other request to `route`. */
export function withFieldList(spec: SourceSpec, route: Route): Route {
  const urls = fieldListUrls(spec);
  return (url, call) => {
    const at = urls.indexOf(url.href);
    if (at < 0) return route(url, call);
    const own = fieldListBody(spec, at);
    // A Socrata or ArcGIS metadata URL also carries the record date, so a reply the test scripted keeps its keys.
    let scripted: Scripted | undefined;
    try {
      scripted = route(url, call);
    } catch {
      scripted = undefined;
    }
    const json = scripted?.json;
    if (scripted !== undefined && scripted.fault === undefined && json !== null && typeof json === 'object' && !Array.isArray(json)) {
      return { ...scripted, json: { ...(json as Record<string, unknown>), ...own } };
    }
    return { json: own };
  };
}

// Each world gets a clock 20 minutes after the last, so the engine's 15 minute field-list cache never
// carries a list from one generated Spec to the next.
let tick = Date.UTC(2040, 0, 1);

export function freshClock(): () => Date {
  tick += 20 * 60_000;
  const at = tick;
  return () => new Date(at);
}
