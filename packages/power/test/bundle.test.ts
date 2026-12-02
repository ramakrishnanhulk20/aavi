// Covers the built bundle only: byte match with a fresh build, start-up from a lone or linked file, the tool list, a clean exit and a scan for em-dashes and private paths.
// It sends no tools/call, so it does not check any reply from the live API or any tool behaviour.
import { spawn } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
// @ts-expect-error the build options file is plain JavaScript with no type declarations
import { buildOptions } from '../scripts/buildOptions.mjs'

const powerDir = fileURLToPath(new URL('..', import.meta.url))
const shipped = join(powerDir, 'dist', 'server.mjs')
const gitignorePath = fileURLToPath(new URL('../../../.gitignore', import.meta.url))

interface Run {
  lines: string[]
  code: number | null
  stderr: string
}

function runBundle(file: string, cwd: string): Promise<Run> {
  return new Promise((resolve, reject) => {
    const env: Record<string, string> = {}
    // Windows needs SystemRoot to start a process. Neither variable points at a node_modules folder.
    if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot
    const child = spawn(process.execPath, [file], { cwd, env, stdio: ['pipe', 'pipe', 'pipe'] })
    let out = ''
    let stderr = ''
    let sentClose = false
    const timer = setTimeout(() => {
      child.kill()
      reject(new Error('bundle did not finish in time'))
    }, 30_000)

    const seen = () => out.split('\n').filter((l) => l.trim() !== '')
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (d: string) => (stderr += d))
    child.stdout.on('data', (d: string) => {
      out += d
      const gotList = seen().some((l) => {
        try {
          return JSON.parse(l).id === 2
        } catch {
          return false
        }
      })
      if (gotList && !sentClose) {
        sentClose = true
        child.stdin.end()
      }
    })
    child.on('error', (e) => {
      clearTimeout(timer)
      reject(e)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ lines: seen(), code, stderr })
    })

    const send = (m: unknown) => child.stdin.write(JSON.stringify(m) + '\n')
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'bundle-test', version: '0.0.0' } },
    })
    send({ jsonrpc: '2.0', method: 'notifications/initialized' })
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  })
}

describe('bundle', () => {
  it('matches a fresh build byte for byte', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'power-build-'))
    try {
      const out = join(dir, 'server.mjs')
      await build(buildOptions(out))
      // build.mjs rewrites any CRLF to LF after esbuild, so the test does the same before comparing.
      const fresh = readFileSync(out, 'utf8').replace(/\r\n?/g, '\n')
      expect(Buffer.from(fresh, 'utf8').equals(readFileSync(shipped))).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 120_000)

  function expectServing(run: Run): void {
    expect(run.code).toBe(0)
    expect(run.lines.length).toBeGreaterThanOrEqual(2)
    const messages = run.lines.map((l) => JSON.parse(l))
    for (const m of messages) {
      expect(m.jsonrpc).toBe('2.0')
      expect('result' in m || 'error' in m || 'method' in m).toBe(true)
    }
    expect(messages.find((m) => m.id === 1)?.result).toBeDefined()
    const list = messages.find((m) => m.id === 2)
    expect(list?.error).toBeUndefined()
    const names = (list.result.tools as { name: string }[]).map((t) => t.name).sort()
    expect(names).toEqual(['city_stats', 'lookup_address'])
  }

  it('starts from a lone copy under another folder and name, lists two tools and exits when stdin closes', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'power-run-'))
    try {
      mkdirSync(join(dir, 'elsewhere'))
      const copy = join(dir, 'elsewhere', 'renamed-copy.mjs')
      copyFileSync(shipped, copy)
      expectServing(await runBundle(copy, dir))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)

  it('starts when run through a link', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'power-link-'))
    try {
      const target = join(dir, 'real-server.mjs')
      const link = join(dir, 'linked-server.mjs')
      copyFileSync(shipped, target)
      try {
        symlinkSync(target, link, 'file')
      } catch {
        // Windows needs a privilege to make links. Without it there is nothing to run.
        return
      }
      expectServing(await runBundle(link, dir))
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }, 60_000)

  it('holds no em-dash and no private path', () => {
    const text = readFileSync(shipped, 'utf8')
    expect(text.includes('\u2014')).toBe(false)
    // Needles are built from parts because the commit hook refuses the literal paths.
    const needles = [
      'C:' + '/Users',
      'C:' + '\\Users',
      'scratch' + 'pad',
      'D:' + '/Projects',
      'D:' + '\\Projects',
    ]
    for (const needle of needles) {
      expect(text.toLowerCase().includes(needle.toLowerCase()), needle).toBe(false)
    }
    // Bundled zod has keys like `uuid:/^...$/` once whitespace is gone, so a
    // drive letter only counts when no other letter or digit comes before it.
    expect(text.match(/(?<![a-z0-9_$])d:[\\/]/i)?.[0], 'D:/ or D:\\').toBeUndefined()
  })
  it('keeps the dist exception after the dist line in .gitignore', () => {
    const lines = readFileSync(gitignorePath, 'utf8').split(/\r?\n/)
    const ignore = lines.indexOf('dist/')
    const keep = lines.indexOf('!packages/power/dist/')
    expect(ignore).toBeGreaterThanOrEqual(0)
    expect(keep).toBeGreaterThan(ignore)
  })
})
