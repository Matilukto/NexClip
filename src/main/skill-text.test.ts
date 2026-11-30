import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// The skill is for any AI agent (ADR 0009). No test can prove an agent understands it: only a real run does. These hold
// the parts every agent relies on.
const folder = fileURLToPath(new URL('../../skills/nexclip/', import.meta.url))
const files = readdirSync(folder)
const read = (file: string) => readFileSync(join(folder, file), 'utf8').replace(/\r\n/g, '\n')
const guides = files.filter((f) => f.endsWith('.md'))

/** The numbered items under each "## Steps" heading, each with its whole text. */
const steps = (text: string) =>
  text
    .split(/^## /m)
    .filter((section) => section.startsWith('Steps\n'))
    .flatMap((section) => section.split(/^(?=\d+\. )/m).slice(1))

describe('the NexClip skill', () => {
  it('names no agent in any file', () => {
    expect(files.filter((f) => /Claude/.test(read(f)))).toEqual([])
  })

  it('keeps its name and description, and says what an agent needs and what to do without it', () => {
    const skill = read('SKILL.md')
    expect(skill).toMatch(/^---\nname: nexclip\ndescription: .+\n---\n/)
    const needs = /^## What you need\n([\s\S]*?)^## /m.exec(skill)?.[1] ?? ''
    for (const need of [/Read and edit files/, /Run commands/, /Node 18/, /image/, /say which check you skipped/, /folder that holds this file/]) expect(needs).toMatch(need)
  })

  it('has the agent write the neutral connection file', () => {
    expect(read('SKILL.md')).toContain('.nexclip/agent.json')
  })

  it('ends every step with how to know it is done', () => {
    for (const guide of guides) {
      const list = steps(read(guide))
      expect(list.length, guide).toBeGreaterThan(3)
      expect(list.filter((step) => !step.includes('Done when')).map((step) => `${guide}: ${step.slice(0, 60)}`)).toEqual([])
    }
  })

  it('links only to files that come with it', () => {
    for (const guide of guides)
      for (const [, target] of read(guide).matchAll(/\]\((?!https?:|#)([^)]+)\)/g)) expect(existsSync(join(folder, target)), `${guide} -> ${target}`).toBe(true)
  })

  it('says to leave Notes open when they cannot be marked done properly', () => {
    expect(read('fix-notes.md')).toMatch(/cannot run[^\n]*leave the Notes open/i)
  })
})
