// One temporary parent folder per test, and a new empty subfolder for each property run.
// Deleting a folder on every run is slow on Windows and can fail with ENOTEMPTY, so the parent is
// deleted once, at the end.
import { mkdirSync, readdirSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export type RunFolders = {
  /** Creates the parent folder. Call once, before the first run. */
  open(): Promise<string>;
  /** A new subfolder that did not exist before and holds nothing. Throws otherwise. */
  next(): string;
  /** Deletes the parent and everything in it. Call once, after the last run. */
  close(): Promise<void>;
};

export function runFolders(prefix: string): RunFolders {
  let parent = '';
  let count = 0;
  return {
    async open() {
      parent = await mkdtemp(join(tmpdir(), prefix));
      count = 0;
      return parent;
    },
    next() {
      if (parent === '') throw new Error('runFolders: open() was not called');
      count += 1;
      const dir = join(parent, `run-${count}`);
      mkdirSync(dir);
      if (readdirSync(dir).length !== 0) throw new Error(`run folder is not empty: ${dir}`);
      return dir;
    },
    async close() {
      if (parent === '') return;
      const done = parent;
      parent = '';
      await rm(done, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
