// Does not cover the class map diff, the spec parsing, the argument handling or the command entry
// point. Other tests do. This file covers the git side of the scope check: the changed-file list,
// the empty-list message, the two git bounds, a symbolic link, a rename, and what the output leaks.
// The repositories are real and live in a temporary folder. Only the timeout and the output cap use
// an injected runner, because real git cannot be made to hang or to print over one MiB on cue.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  GIT_OUTPUT_CAP_BYTES,
  GIT_TIMEOUT_MS,
  ScopeFault,
  listChangedFiles,
  main,
  realScopeDeps,
  type GitRunner,
} from '../scripts/agent-scope.js';

// Git settings come from the environment, so no repository or global config is written.
// GIT_CONFIG_GLOBAL and GIT_CONFIG_SYSTEM point at an empty path so the user's own config is not read.
const GIT_ENV: Record<string, string> = {
  GIT_AUTHOR_NAME: 'Scope Test',
  GIT_AUTHOR_EMAIL: 'scope-test@example.invalid',
  GIT_COMMITTER_NAME: 'Scope Test',
  GIT_COMMITTER_EMAIL: 'scope-test@example.invalid',
  GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_SYSTEM: process.platform === 'win32' ? 'NUL' : '/dev/null',
  GIT_CONFIG_NOSYSTEM: '1',
};

const saved: Record<string, string | undefined> = {};
beforeAll(() => {
  for (const [name, value] of Object.entries(GIT_ENV)) {
    saved[name] = process.env[name];
    process.env[name] = value;
  }
});
afterAll(() => {
  for (const name of Object.keys(GIT_ENV)) {
    if (saved[name] === undefined) delete process.env[name];
    else process.env[name] = saved[name];
  }
});

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', ['-c', 'core.symlinks=true', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    env: { ...process.env, ...GIT_ENV },
    stdio: 'ignore',
  });
}

function put(root: string, path: string, text: string): void {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, text);
}

// A repository with `main` holding one base file and `agent` branched from it and checked out.
function makeRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'agent-scope-'));
  temps.push(root);
  git(root, 'init', '--initial-branch=main');
  put(root, 'README.md', 'base\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'base');
  git(root, 'checkout', '-b', 'agent');
  return root;
}

function commitAll(root: string): void {
  git(root, 'add', '-A');
  git(root, 'commit', '-m', 'change');
}

function capture(): { lines: string[]; io: { out: (line: string) => void } } {
  const lines: string[] = [];
  return { lines, io: { out: (line) => lines.push(line) } };
}

const FIXTURE = 'packages/sources/test/fixtures/zed/response.json';

describe('agent-scope with real git', () => {
  it('prints the no-changed-files message when the branch has no commit of its own', async () => {
    const root = makeRepo();
    expect(await listChangedFiles(root, realScopeDeps.run)).toEqual([]);

    const { lines, io } = capture();
    const code = await main(['bot', 'bot', root, root], io, realScopeDeps);
    expect(code).toBe(1);
    expect(lines).toEqual(['agent-scope: no changed files', 'agent-scope: fail no-files']);
  });

  it('lists an added and a modified file with their status', async () => {
    const root = makeRepo();
    put(root, 'README.md', 'changed\n');
    put(root, FIXTURE, '{}\n');
    commitAll(root);

    const files = await listChangedFiles(root, realScopeDeps.run);
    expect(files).toHaveLength(2);
    expect(files).toContainEqual({ path: FIXTURE, status: 'added' });
    expect(files).toContainEqual({ path: 'README.md', status: 'modified' });
  });

  it('shows a rename as one delete plus one add', async () => {
    const root = makeRepo();
    git(root, 'mv', 'README.md', 'MOVED.md');
    commitAll(root);

    const files = await listChangedFiles(root, realScopeDeps.run);
    expect(files).toHaveLength(2);
    expect(files).toContainEqual({ path: 'README.md', status: 'deleted' });
    expect(files).toContainEqual({ path: 'MOVED.md', status: 'added' });
  });

  it('refuses a symbolic link under an allowed path', async (ctx) => {
    const root = makeRepo();
    put(root, 'packages/sources/sources/zed.json', '{}\n');
    mkdirSync(join(root, 'packages/sources/test/fixtures/zed'), { recursive: true });
    try {
      symlinkSync('../../../sources/zed.json', join(root, 'packages/sources/test/fixtures/zed/link.json'));
    } catch (error) {
      // Only Windows without the symlink privilege may skip. Anywhere else a failure to
      // create the link is a real failure, so it is rethrown.
      if (process.platform !== 'win32') throw error;
      ctx.skip('Windows cannot create a symbolic link here (no symlink privilege)');
      return;
    }
    commitAll(root);

    const files = await listChangedFiles(root, realScopeDeps.run);
    expect(files).toContainEqual({ path: 'packages/sources/test/fixtures/zed/link.json', status: 'added' });

    const { lines, io } = capture();
    const code = await main(['bot', 'bot', root, root], io, realScopeDeps);
    expect(code).toBe(1);
    expect(lines).toContain('"packages/sources/test/fixtures/zed/link.json"');
    expect(lines[lines.length - 1]).toBe('agent-scope: fail not-regular-file');
  });

  it('keeps the contents of a changed file out of the output', async () => {
    const root = makeRepo();
    const address = ['4821', 'Quiet Maple Street, Springfield'].join(' ');
    put(root, FIXTURE, `{"address":"${address}"}\n`);
    put(root, 'notes.txt', `${address}\n`);
    commitAll(root);

    const { lines, io } = capture();
    const errors: string[] = [];
    await main(['bot', 'bot', root, root], { ...io, err: (line) => errors.push(line) }, realScopeDeps);
    const all = [...lines, ...errors].join('\n');
    expect(all).not.toContain('Quiet Maple');
    expect(all).not.toContain('4821');
    expect(lines[lines.length - 1]).toBe('agent-scope: fail outside-allowed');
  });
});

describe('agent-scope git bounds', () => {
  it('names a timeout and nothing else', async () => {
    const run: GitRunner = async (_args, options) => {
      expect(options.timeoutMs).toBe(GIT_TIMEOUT_MS);
      return { outcome: 'timeout' };
    };
    await expect(listChangedFiles('unused', run)).rejects.toMatchObject({ kind: 'git-timeout' });

    const { lines, io } = capture();
    const code = await main(['bot', 'bot', 'unused', 'unused'], io, { ...realScopeDeps, run });
    expect(code).toBe(1);
    expect(lines).toEqual(['agent-scope: fail git-timeout']);
  });

  it('names an output over the cap and nothing else', async () => {
    const run: GitRunner = async (_args, options) => {
      expect(options.maxBytes).toBe(GIT_OUTPUT_CAP_BYTES);
      return { outcome: 'output-cap' };
    };
    await expect(listChangedFiles('unused', run)).rejects.toBeInstanceOf(ScopeFault);

    const { lines, io } = capture();
    const code = await main(['bot', 'bot', 'unused', 'unused'], io, { ...realScopeDeps, run });
    expect(code).toBe(1);
    expect(lines).toEqual(['agent-scope: fail git-output-cap']);
  });

  it('refuses a runner that returns more than the cap even when it says ok', async () => {
    const run: GitRunner = async () => ({ outcome: 'ok', stdout: 'A\0' + 'x'.repeat(GIT_OUTPUT_CAP_BYTES) + '\0' });
    await expect(listChangedFiles('unused', run)).rejects.toMatchObject({ kind: 'git-output-cap' });
  });
});
