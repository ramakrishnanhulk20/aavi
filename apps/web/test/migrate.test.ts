// Runs db/migrate.mjs as a child process with no database. It does not cover the migration against
// a live Postgres: that the schema applies, and that roles and rows stay unchanged, is an Owner step.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../db/migrate.mjs', import.meta.url));

function run(env: Record<string, string | undefined>) {
  return spawnSync(process.execPath, [script], { env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 20_000 });
}

describe('db/migrate.mjs', () => {
  it('exists', () => {
    expect(existsSync(script)).toBe(true);
  });

  it('exits non-zero and names DATABASE_OWNER_URL when it is not set', () => {
    const env = { ...process.env };
    delete env.DATABASE_OWNER_URL;
    const result = run(env);
    expect(result.status).not.toBe(0);
    expect(result.status).not.toBeNull();
    expect(result.stderr).toContain('DATABASE_OWNER_URL is not set');
  });

  it('treats an empty DATABASE_OWNER_URL as not set', () => {
    const result = run({ ...process.env, DATABASE_OWNER_URL: '' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('DATABASE_OWNER_URL is not set');
  });

  it('reads only DATABASE_OWNER_URL and changes no roles', () => {
    expect(existsSync(script)).toBe(true);
    const text = readFileSync(script, 'utf8');
    expect(text).toContain('DATABASE_OWNER_URL');
    expect(text).not.toMatch(/\b(create|alter|drop)\s+role\b/i);
    expect(text).not.toMatch(/\b(insert\s+into|update\s+\w+\s+set|delete\s+from|truncate)\b/i);
    expect(text).toContain('schema.sql');
  });
});
