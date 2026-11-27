// Does not cover the property that sameLine equals the four-step fold, the Confirm_Result, or any Geocoder call.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sameLine } from '../src/address.js';

const number = ['15', '00'].join('');
const street = ['Mari', 'lla'].join('');
const town = ['Dal', 'las'].join('');
const zip = ['752', '01'].join('');

describe('sameLine worked examples', () => {
  it('treats commas and letter case as the same line', () => {
    const typed = `${number} ${street} St, ${town}, TX ${zip}`;
    const matched = `${number} ${street.toUpperCase()} ST, ${town.toUpperCase()}, TX, ${zip}`;
    expect(sameLine(typed, matched)).toBe(true);
  });

  it('does not treat an added direction as the same line', () => {
    expect(sameLine(`${number} N ${street} St`, `${number} ${street.toUpperCase()} ST`)).toBe(false);
  });

  it('does not treat a letter after the house number as the same line', () => {
    const base = ['1', '0'].join('');
    expect(sameLine(`${base}A W 14th Ave`, `${base} W 14TH AVE`)).toBe(false);
  });
});

describe('address.ts matching rule', () => {
  it('holds no street type or direction table', () => {
    const source = readFileSync(new URL('../src/address.ts', import.meta.url), 'utf8').toUpperCase();
    for (const word of ['AVENUE', 'BOULEVARD', 'STREET"', "STREET'", 'ROAD', 'LANE', 'NORTH', 'SOUTH', 'EAST', 'WEST']) {
      expect(source).not.toContain(word);
    }
    expect(source).not.toMatch(/['"]ST['"]\s*:/);
    expect(source).not.toMatch(/['"]AVE['"]/);
  });
});
