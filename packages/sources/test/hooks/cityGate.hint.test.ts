// Does not cover the gate command itself or the other hint texts. It reads the hint only through the failure message of an unknown-source gate step.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runGateForKey, type GateRunner } from '../../../../.kiro/hooks/scripts/city-gate.mjs';

const roots: string[] = [];

afterEach(() => {
  while (roots.length > 0) rmSync(roots.pop() as string, { recursive: true, force: true });
});

async function unknownSourceMessage(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'city-gate-hint-'));
  roots.push(root);
  const runner: GateRunner = async (step) =>
    step.name === 'gate'
      ? { code: 2, output: 'error: unknown-source denver', timedOut: false }
      : { code: 0, output: '', timedOut: false };
  const result = await runGateForKey('denver', root, runner, {}, {});
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error('expected a failure');
  return result.message;
}

describe('city gate unknown-source hint', () => {
  it('does not name an import line (Requirement 12.2, 12.4)', async () => {
    const message = await unknownSourceMessage();
    expect(message).toContain('hint:');
    expect(message.toLowerCase()).not.toContain('import line');
  });

  it('tells the builder to run the fingerprint command (Requirement 12.3, 12.4)', async () => {
    const message = await unknownSourceMessage();
    expect(message).toContain('fingerprint');
  });
});
