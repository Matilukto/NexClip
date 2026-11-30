import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

// The app works with any AI agent (ADR 0009): nothing it shows names one. Comments are not shown, and the lowercase
// paths .nexclip/claude.json and ~/.claude are real names.
const src = fileURLToPath(new URL('../../', import.meta.url))
const uncommented = (code: string) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{}(),])\/\/.*$/gm, '$1')

it('no page text names Claude', () => {
  expect(readFileSync(join(src, 'renderer/index.html'), 'utf8')).not.toMatch(/Claude/)
})

it('no message in the app or main names Claude', () => {
  const files = ['renderer', 'main'].flatMap((dir) =>
    readdirSync(join(src, dir), { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
      .map((f) => join(src, dir, f)),
  )
  expect(files.length).toBeGreaterThan(20)
  expect(files.flatMap((f) => uncommented(readFileSync(f, 'utf8')).split('\n').filter((line) => /Claude/.test(line)).map((line) => `${f}: ${line.trim()}`))).toEqual([])
})
