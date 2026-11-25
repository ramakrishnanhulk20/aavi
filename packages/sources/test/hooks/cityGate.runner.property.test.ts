// Does not cover timeouts, the output size cap, killing a process tree, or a real npm run.
// The spawn function is replaced, so no process starts. The shell and env options are checked only as passed.
// The whole-flow test calls runHookEvent with a temporary repository root, so the report file is
// written there and never under the real repository.
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import fc from 'fast-check';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RUNS_HEAVY } from '../helpers/propertyConfig.js';

type SpawnCall = { command: string; second: unknown; options: Record<string, unknown> };

const calls = vi.hoisted(() => [] as unknown[][]);

vi.mock('node:child_process', () => ({
  spawn: (...args: unknown[]) => {
    calls.push(args);
    const child = new EventEmitter() as EventEmitter & {
      stdout: EventEmitter;
      stderr: EventEmitter;
      pid: number;
    };
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.pid = 1;
    setImmediate(() => child.emit('close', 0));
    return child;
  },
}));

const { makeRunner, runGateForKey, runHookEvent } = await import('../../../../.kiro/hooks/scripts/city-gate.mjs');

const tempRoot = mkdtempSync(join(tmpdir(), 'city-gate-runner-'));
mkdirSync(join(tempRoot, 'packages', 'sources', 'sources'), { recursive: true });
afterAll(() => rmSync(tempRoot, { recursive: true, force: true }));

const key = fc.stringMatching(/^[a-z][a-z0-9-]{0,19}$/);
const otherPlatform = fc.constantFrom('linux', 'darwin', 'freebsd', 'aix');

async function runAll(platform: string, k: string): Promise<SpawnCall[]> {
  calls.length = 0;
  const result = await runGateForKey(k, '/repo', makeRunner(platform), { build: true, test: true });
  expect(result.ok).toBe(true);
  return calls.map((c) => ({
    command: c[0] as string,
    second: c[1],
    options: (c.length > 2 ? c[2] : c[1]) as Record<string, unknown>,
  }));
}

describe('runner shape per platform', () => {
  beforeEach(() => {
    calls.length = 0;
  });

  it('on win32 passes one shell command string with the key and shell: true', async () => {
    await fc.assert(
      fc.asyncProperty(key, async (k) => {
        const seen = await runAll('win32', k);
        expect(seen.map((s) => s.command)).toEqual([
          'npm run build',
          `npm run gate -- ${k}`,
          'npm test',
        ]);
        for (const s of seen) {
          expect(typeof s.second).toBe('object');
          expect(Array.isArray(s.second)).toBe(false);
          expect(s.options.shell).toBe(true);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('elsewhere passes npm with an argument list and no shell', async () => {
    await fc.assert(
      fc.asyncProperty(otherPlatform, key, async (platform, k) => {
        const seen = await runAll(platform, k);
        expect(seen.map((s) => s.command)).toEqual(['npm', 'npm', 'npm']);
        expect(seen.map((s) => s.second)).toEqual([
          ['run', 'build'],
          ['run', 'gate', '--', k],
          ['test'],
        ]);
        for (const s of seen) {
          expect(s.options.shell === undefined || s.options.shell === false).toBe(true);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('runHookEvent starts build, gate and test once each, in that shape, on every platform', async () => {
    await fc.assert(
      fc.asyncProperty(fc.constantFrom('win32', 'linux', 'darwin'), key, async (platform, k) => {
        writeFileSync(join(tempRoot, 'packages', 'sources', 'sources', k + '.json'), '{}');
        calls.length = 0;
        const eventText = JSON.stringify({ path: 'packages/sources/sources/' + k + '.json' });
        const result = await runHookEvent(eventText, tempRoot, makeRunner(platform), {}, () => new Date(0));
        expect(result.code).toBe(0);
        if (platform === 'win32') {
          expect(calls.map((c) => c[0])).toEqual(['npm run build', 'npm run gate -- ' + k, 'npm test']);
        } else {
          expect(calls.map((c) => [c[0], c[1]])).toEqual([
            ['npm', ['run', 'build']],
            ['npm', ['run', 'gate', '--', k]],
            ['npm', ['test']],
          ]);
        }
      }),
      { numRuns: RUNS_HEAVY },
    );
  });

  it('keeps the key as its own list element on the gate step', async () => {
    const seen = await runAll('linux', 'akron');
    expect(seen[1].second).toEqual(['run', 'gate', '--', 'akron']);
  });
});
