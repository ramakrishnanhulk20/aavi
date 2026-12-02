import { guardedJson } from './net.js';
import type { Deps, Point, WaterSystem } from './types.js';

export type { WaterSystem } from './types.js';

export const EPA_WATER_BOUNDARY_URL =
  'https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/Water_System_Boundaries/FeatureServer/0/query';

const TIMEOUT_MS = 8_000;
const MAX_SYSTEMS = 3;
const MAX_NAME = 80;
const ID_SHAPE = /^[A-Z]{2}[0-9]{7}$/;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanName(raw: string): string {
  return Array.from(raw.replace(CONTROL, '')).slice(0, MAX_NAME).join('').trim();
}

// The answer only names systems. It never picks a source, carries no class and no
// link, so a wrong or missing entry here cannot change what a family is told (C43).
export async function epaSystemsAt(point: Point, deps: Deps): Promise<WaterSystem[] | null> {
  if (!Number.isFinite(point.lon) || !Number.isFinite(point.lat)) return null;

  const params = new URLSearchParams({
    geometry: `${point.lon},${point.lat}`,
    geometryType: 'esriGeometryPoint',
    inSR: '4326',
    spatialRel: 'intersects',
    outFields: 'PWSID,PWS_Name',
    returnGeometry: 'false',
    resultRecordCount: String(MAX_SYSTEMS),
    f: 'json',
  });

  const result = await guardedJson(`${EPA_WATER_BOUNDARY_URL}?${params.toString()}`, deps, TIMEOUT_MS);
  if (!result.ok) return null;

  const body = result.value;
  if (!isRecord(body) || 'error' in body || !Array.isArray(body.features)) return null;

  const systems: WaterSystem[] = [];
  for (const feature of body.features as unknown[]) {
    if (!isRecord(feature) || !isRecord(feature.attributes)) return null;
    const { PWSID, PWS_Name } = feature.attributes;
    if (typeof PWSID !== 'string' || !ID_SHAPE.test(PWSID)) return null;
    if (typeof PWS_Name !== 'string') return null;
    const name = cleanName(PWS_Name);
    if (name.length === 0) return null;
    systems.push({ id: PWSID, name });
  }
  return systems.slice(0, MAX_SYSTEMS);
}
