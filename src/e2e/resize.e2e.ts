import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boxesOf } from './box'
import { launch } from './launch'
import { wav } from './wav'

function project(sounds = 0) {
  const dir = mkdtempSync(join(tmpdir(), 'nexclip-resize-'))
  const audio = Array.from({ length: sounds }, (_, i) => ({ file: `t${i}.wav`, start: 0, volume: 1 }))
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ size: { w: 108, h: 192 }, fps: 30, scenes: ['a.html'], audio }))
  writeFileSync(join(dir, 'a.html'), '<canvas id="c" width="108" height="192"></canvas><script>window.TOTAL = 2; window.renderAt = () => {}</script>')
  for (const a of audio) writeFileSync(join(dir, a.file), wav(1))
  return dir
}
const remove = (...dirs: string[]) => dirs.forEach((d) => rmSync(d, { recursive: true, force: true, maxRetries: 10 }))
// NaN while an element has no box yet, so a poll retries instead of throwing.
const box = async (page: Page, s: string) => (await page.locator(s).boundingBox()) ?? { x: NaN, y: NaN, width: NaN, height: NaN }
const width = (page: Page, s: string) => async () => Math.round((await box(page, s)).width)
// A divider is moved a frame after its panel (a resized window): grabbed sooner, the press can miss where it went.
const BESIDE = {
  '#split-side': ['.side', (d: Box, p: Box) => d.x + d.width / 2 - (p.x + p.width + 8)],
  '#split-notes': ['.notes', (d: Box, p: Box) => d.x + d.width / 2 - (p.x - 8)],
  '#split-timeline': ['#timeline', (d: Box, p: Box) => d.y + d.height / 2 - (p.y - 8)],
} as const
type Box = { x: number; y: number; width: number; height: number }
async function drag(page: Page, s: keyof typeof BESIDE, dx: number, dy: number) {
  const [panel, off] = BESIDE[s]
  await expect
    .poll(async () => {
      const [divider, beside] = await boxesOf(page, s, panel)
      return Math.abs(off(divider, beside))
    })
    .toBeLessThanOrEqual(1)
  const b = await box(page, s)
  const [x, y] = [b.x + b.width / 2, b.y + b.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y + dy, { steps: 8 })
  await page.mouse.up()
}

test('each divider resizes its panel, arrow keys work, double-click restores, sizes survive a restart', async () => {
  const dir = project(1)
  const user = mkdtempSync(join(tmpdir(), 'nexclip-resize-user-'))
  let run = await launch({ project: dir, userData: user })
  try {
    const { page } = run
    await page.setViewportSize({ width: 1440, height: 900 })
    await expect(page.locator('#lanes > div')).toHaveCount(1)
    await drag(page, '#split-side', 60, 0)
    await expect.poll(width(page, '.side')).toBe(300)
    await drag(page, '#split-notes', -60, 0)
    await expect.poll(width(page, '.notes')).toBe(350)
    const before = (await box(page, '#timeline')).height
    await drag(page, '#split-timeline', 0, -80) // up, across the Scene iframe: the drag must not be lost
    await expect.poll(async () => Math.abs((await box(page, '#timeline')).height - before - 80)).toBeLessThanOrEqual(1)

    const frame = await page.locator('#frame-no').textContent()
    await page.locator('#split-side').focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(width(page, '.side')).toBe(310)
    expect(await page.locator('#frame-no').textContent()).toBe(frame) // the arrow resized, it did not step a Frame
    await page.locator('#split-notes').dblclick()
    await expect.poll(width(page, '.notes')).toBe(290)

    await run.app.close()
    run = await launch({ project: dir, userData: user })
    await run.page.setViewportSize({ width: 1440, height: 900 })
    await expect.poll(width(run.page, '.side')).toBe(310)
  } finally {
    await run.app.close()
    remove(dir, user)
  }
})

test('large sizes shrink to fit 1000x700 and come back when there is room', async () => {
  const dir = project(1)
  const { app, page } = await launch({ project: dir })
  try {
    await page.setViewportSize({ width: 1800, height: 1000 })
    await drag(page, '#split-side', 600, 0)
    await drag(page, '#split-notes', -600, 0)
    await expect.poll(width(page, '.side')).toBe(420)
    await expect.poll(width(page, '.notes')).toBe(480)
    await page.setViewportSize({ width: 1000, height: 700 })
    await expect(async () => {
      expect((await box(page, '#view')).width).toBeGreaterThanOrEqual(389)
      expect((await box(page, '#view')).height).toBeGreaterThanOrEqual(299)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }).toPass({ timeout: 5000 })
    await page.setViewportSize({ width: 1800, height: 1000 })
    await expect.poll(width(page, '.side')).toBe(420)
    await expect.poll(width(page, '.notes')).toBe(480)
  } finally {
    await app.close()
    remove(dir)
  }
})

test('no Timeline divider in Set-up state', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nexclip-resize-empty-'))
  const { app, page } = await launch({ project: dir, waitForExport: false })
  try {
    await expect(page.locator('#tl-waiting')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('#split-side')).toBeVisible()
    await expect(page.locator('#split-timeline')).toBeHidden()
  } finally {
    await app.close()
    remove(dir)
  }
})

test('eight sound rows scroll under a fixed ruler and Scene strip; the preview keeps its room', async () => {
  const dir = project(8)
  const { app, page } = await launch({ project: dir })
  try {
    await expect(page.locator('#lanes > div')).toHaveCount(8)
    for (const size of [{ width: 1440, height: 900 }, { width: 1000, height: 700 }]) {
      await page.setViewportSize(size)
      await expect.poll(async () => (await box(page, '#view')).height).toBeGreaterThanOrEqual(299)
    }
    const strip = (await box(page, '#strips')).y
    const last = page.locator('#lanes > div').nth(7).locator('.lane')
    await page.locator('#lanes > div').nth(6).locator('.lane').focus()
    await page.keyboard.press('Tab') // the last row's remove button
    await page.keyboard.press('Tab') // the last row's block: the keyboard's way in
    await expect(last).toBeFocused()
    await expect(last).toBeInViewport({ ratio: 1 })
    expect(Math.abs((await box(page, '#strips')).y - strip)).toBeLessThanOrEqual(1) // the Scene strip stayed
    const [row, head] = [await box(page, '#lanes > div:nth-child(8) .lane'), await box(page, '.tl-head')]
    expect(row.y).toBeGreaterThanOrEqual(head.y + head.height - 1)
    const [playhead, view] = [await box(page, '#playhead'), await box(page, '#tl-scroll')]
    expect(playhead.y + playhead.height).toBeGreaterThanOrEqual(view.y + view.height - 24)
    // The playhead's head stays at the top of the view while the rows scroll.
    const headTop = await page.locator('#playhead').evaluate((el) => el.getBoundingClientRect().top + parseFloat(getComputedStyle(el, '::before').top))
    expect(headTop).toBeGreaterThanOrEqual(view.y - 1)
    // In every theme, Glass's see-through panels included, no row shows through the fixed top: its base colour is solid.
    for (const theme of ['dark', 'light', 'glass']) {
      const base = await page.evaluate((t) => ((document.documentElement.dataset.theme = t), getComputedStyle(document.querySelector('.tl-head')!).backgroundColor), theme)
      expect(base.startsWith('rgb('), `${theme}: ${base}`).toBe(true) // not rgba()
    }
  } finally {
    await app.close()
    remove(dir)
  }
})

test('Notes actions stay inside the panel at every width, with no sideways scroll', async () => {
  const dir = project()
  const note = (n: number, done: boolean) => ({ n, text: 'The beam sweeps too fast, slow it down', done, scene: 'a.html', sceneTime: 0.5, time: 0.5, frame: 15, point: { x: 50, y: 50 }, created: '2026-11-30T00:00:00Z', updated: '2026-11-30T00:00:00Z' })
  writeFileSync(join(dir, 'notes.json'), JSON.stringify({ version: 1, next: 3, notes: [note(1, true), note(2, false)] }))
  const { app, page } = await launch({ project: dir })
  try {
    await page.setViewportSize({ width: 1000, height: 700 })
    await expect(page.locator('#note-list li')).toHaveCount(2)
    const fits = () =>
      page.locator('#note-list').evaluate((list) => {
        const edge = list.getBoundingClientRect()
        const out = [...list.querySelectorAll('.acts button')].filter((b) => {
          const r = b.getBoundingClientRect()
          return r.left < edge.left - 0.5 || r.right > edge.left + list.clientWidth + 0.5
        })
        return { sideways: list.scrollWidth - list.clientWidth, outside: out.length }
      })
    const ok = { sideways: 0, outside: 0 }
    await expect.poll(fits).toEqual(ok) // the default width, 290
    await drag(page, '#split-notes', 300, 0)
    await expect.poll(width(page, '.notes')).toBe(240)
    await expect.poll(fits).toEqual(ok)
  } finally {
    await app.close()
    remove(dir)
  }
})

test('the drop line paints over the fixed top of the Timeline', async () => {
  const dir = project()
  const { app, page } = await launch({ project: dir })
  try {
    // What is on top where the line crosses the Scene strip. The line takes no pointer, so it is let take one to be found.
    const onTop = () =>
      page.evaluate(() => {
        const line = document.getElementById('drop-at')!
        line.hidden = false
        line.style.left = '40px'
        line.style.pointerEvents = 'auto'
        const r = line.getBoundingClientRect()
        const strip = document.getElementById('strips')!.getBoundingClientRect()
        return document.elementFromPoint(r.left + r.width / 2, strip.top + strip.height / 2)?.id
      })
    await expect.poll(onTop).toBe('drop-at')
  } finally {
    await app.close()
    remove(dir)
  }
})

test('a shaky click on a divider in a small window keeps the saved size', async () => {
  const dir = project()
  const { app, page } = await launch({ project: dir })
  try {
    await page.setViewportSize({ width: 1800, height: 1000 })
    await drag(page, '#split-notes', -600, 0)
    await expect.poll(width(page, '.notes')).toBe(480)
    await page.setViewportSize({ width: 1000, height: 700 })
    await expect.poll(width(page, '.notes')).toBe(290)
    await drag(page, '#split-notes', -2, 0) // a click with a little jitter
    await page.setViewportSize({ width: 1800, height: 1000 })
    await expect.poll(width(page, '.notes')).toBe(480)
  } finally {
    await app.close()
    remove(dir)
  }
})

test('a window made shorter never scrolls the page, not even before the dividers are placed anew', async () => {
  const dir = project(1)
  const { app, page } = await launch({ project: dir })
  try {
    await page.setViewportSize({ width: 1280, height: 900 })
    await expect.poll(async () => Math.round((await box(page, '#split-side')).height)).toBe(Math.round((await box(page, '.side')).height))
    // A resize listener runs before the dividers' next frame: what it reads is what that frame would have to fix.
    await page.evaluate(() => addEventListener('resize', () => ((window as any).tall ??= document.documentElement.scrollHeight - innerHeight)))
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect.poll(() => page.evaluate(() => (window as any).tall)).toBeDefined()
    expect(await page.evaluate(() => (window as any).tall)).toBeLessThanOrEqual(0)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 })
  }
})
