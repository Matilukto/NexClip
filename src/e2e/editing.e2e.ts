import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boxOf } from './box'
import { answerSave, launch, type LaunchOptions } from './launch'
import { wav } from './wav'

// One 3 s Scene, red, green, blue by the second, and a 3 s tone from 0 s. The Scene holds Frame 30 while an Export runs,
// until openGate().
function project() {
  const dir = mkdtempSync(join(tmpdir(), 'nexclip-editing-'))
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ size: { w: 1080, h: 1080 }, fps: 30, scenes: ['a.html'], audio: [{ file: 'tone.wav', start: 0, volume: 1 }] }))
  writeFileSync(
    join(dir, 'a.html'),
    `<canvas id="c" width="1080" height="1080"></canvas><script>
      const g = document.getElementById('c').getContext('2d')
      window.TOTAL = 3
      let open; const gate = new Promise((r) => (open = r)); window.openGate = () => open()
      const exporting = () => parent.document.getElementById('export-label').textContent === 'Cancel'
      window.renderAt = async (t) => {
        g.fillStyle = ['#ff0000', '#00ff00', '#0000ff'][Math.min(2, Math.floor(t + 1e-6))]; g.fillRect(0, 0, 1080, 1080)
        if (t === 1 && exporting()) await gate
      }
    </script>`,
  )
  writeFileSync(join(dir, 'tone.wav'), wav(3))
  return dir
}

const saved = (dir: string) => {
  try {
    return JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as { scenes: unknown[]; audio: unknown[] }
  } catch {
    return { scenes: [], audio: [] } // read mid-write
  }
}
const scenes = (dir: string) => saved(dir).scenes
const strips = (page: Page) => page.locator('#strips > div')
const blocks = (page: Page) => page.locator('#lanes .lane')
const button = (page: Page, id: 'undo' | 'redo' | 'cut' | 'delete') => page.locator(`#${id}`)
// #scrub is not shown: set it as its own input would.
const seek = (page: Page, t: number) => page.locator('#scrub').evaluate((el, v) => ((el as HTMLInputElement).value = v, el.dispatchEvent(new Event('input'))), String(t))
const enabled = (page: Page) => page.evaluate(() => ['undo', 'redo', 'cut', 'delete'].filter((id) => !(document.getElementById(id) as HTMLButtonElement).disabled))
// A click on a block at Project time t, which selects it and moves the playhead there. The ruler's span is 0..duration.
async function clickAt(page: Page, block: ReturnType<typeof strips>, t: number, duration = 3) {
  const [track, b] = [await boxOf(page.locator('#tl-track')), await boxOf(block)]
  await page.mouse.click(track.x + (t / duration) * track.width + 0.5, b.y + b.height / 2)
}

async function withApp(run: (page: Page, dir: string) => Promise<void>, onLaunch?: LaunchOptions['onLaunch']) {
  const dir = project()
  const { app, page } = await launch({ project: dir, onLaunch })
  try {
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect(page.locator('#lanes .lane > svg')).toHaveCount(1) // the tone decoded
    await run(page, dir)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 })
  }
}

// Cuts the Scene at 1 s and 2 s: three pieces, the last selected.
async function cutInThree(page: Page, dir: string) {
  await clickAt(page, strips(page).first(), 0.5)
  await seek(page, 1)
  await button(page, 'cut').click()
  await expect.poll(() => scenes(dir)).toHaveLength(2)
  await expect(strips(page)).toHaveCount(2)
  await seek(page, 2)
  await page.keyboard.press('s')
  await expect.poll(() => scenes(dir)).toHaveLength(3)
  await expect(strips(page)).toHaveCount(3)
}
const MIDDLE_GONE = [{ file: 'a.html', to: 1 }, { file: 'a.html', from: 2 }]

test('select, cut and delete Scene pieces with the buttons and keys; undo and redo walk the edits', async () => {
  await withApp(async (page, dir) => {
    await expect.poll(() => enabled(page)).toEqual([])

    await clickAt(page, strips(page).first(), 0.5)
    await expect(strips(page).first()).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#frame-no')).toHaveText('F 15') // the click moved the playhead too
    await expect.poll(() => enabled(page)).toEqual(['cut']) // the only Scene piece cannot be deleted
    await seek(page, 0)
    await expect.poll(() => enabled(page)).toEqual([]) // nothing to cut on a piece's first Frame

    await cutInThree(page, dir)
    await clickAt(page, strips(page).nth(1), 1.5)
    await expect(strips(page).nth(1)).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#timeline [aria-selected="true"]')).toHaveCount(1)
    await page.keyboard.press('Delete')
    await expect.poll(() => scenes(dir)).toEqual(MIDDLE_GONE)
    await expect(strips(page)).toHaveCount(2)
    await expect(page.locator('#scene-list li')).toHaveCount(2)
    await expect.poll(() => page.locator('#scrub').getAttribute('max')).toBe(String(59 / 30)) // 2 s of video
    await expect.poll(() => enabled(page)).toEqual(['undo'])

    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => scenes(dir)).toHaveLength(3)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => scenes(dir)).toHaveLength(2)
    await button(page, 'undo').click()
    await expect.poll(() => scenes(dir)).toEqual(['a.html'])
    await expect.poll(() => enabled(page)).toEqual(['redo'])
    await page.keyboard.press('ControlOrMeta+y')
    await expect.poll(() => scenes(dir)).toHaveLength(2)
    await page.keyboard.press('ControlOrMeta+Shift+z')
    await expect.poll(() => scenes(dir)).toHaveLength(3)
    await button(page, 'redo').click()
    await expect.poll(() => scenes(dir)).toEqual(MIDDLE_GONE)

    // Escape and empty space clear the selection.
    await clickAt(page, strips(page).first(), 0.5, 2)
    await page.keyboard.press('Escape')
    await expect(page.locator('#timeline [aria-selected="true"]')).toHaveCount(0)
    await expect(button(page, 'delete')).toBeDisabled()
  })
})

test('edits made without waiting all land, in order, and the file matches the screen', async () => {
  await withApp(async (page, dir) => {
    await cutInThree(page, dir)
    await clickAt(page, strips(page).nth(1), 1.5)
    for (const key of ['Delete', 'ControlOrMeta+z', 'ControlOrMeta+z']) await page.keyboard.press(key)
    await expect.poll(() => scenes(dir)).toHaveLength(2)
    await expect(strips(page)).toHaveCount(2)
    // The last write has landed once a further edit does, built on it.
    await page.keyboard.press('ControlOrMeta+y')
    await expect.poll(() => scenes(dir)).toHaveLength(3)
    await expect(strips(page)).toHaveCount(3)
    await expect(page.locator('#files')).not.toContainText('changed outside NexClip')
  })
})

test('sound pieces: cut keeps one row; the Delete button removes a piece', async () => {
  await withApp(async (page, dir) => {
    await clickAt(page, blocks(page).first(), 0.5)
    await expect(blocks(page).first()).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('#frame-no')).toHaveText('F 15')
    await seek(page, 1)
    await page.keyboard.press('s')
    await expect.poll(() => saved(dir).audio).toEqual([{ file: 'tone.wav', start: 0, volume: 1, to: 1 }, { file: 'tone.wav', start: 1, volume: 1, from: 1 }])
    await expect(blocks(page)).toHaveCount(2)
    await expect(page.locator('#lanes > div')).toHaveCount(1)
    await expect(page.locator('#lanes button')).toHaveCount(0) // the toolbar and key took the remove button's place
    await expect(button(page, 'delete')).toBeEnabled()
    await button(page, 'delete').click()
    await expect.poll(() => saved(dir).audio).toEqual([{ file: 'tone.wav', start: 0, volume: 1, to: 1 }])
    await expect(blocks(page)).toHaveCount(1)
    expect(scenes(dir)).toEqual(['a.html'])
    // A sound moved by its arrow keys is an edit too, and undo takes it back.
    await blocks(page).first().focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(() => (saved(dir).audio[0] as { start: number }).start).toBeCloseTo(1 / 30, 6)
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => (saved(dir).audio[0] as { start: number }).start).toBe(0)
  })
})

test('while typing a Note the shortcuts stay the text’s own', async () => {
  await withApp(async (page, dir) => {
    await cutInThree(page, dir)
    const before = readFileSync(join(dir, 'project.json'), 'utf8')
    await clickAt(page, strips(page).nth(1), 1.5)
    await page.keyboard.press('n')
    const marks = await boxOf(page.locator('#marks'))
    await page.mouse.click(marks.x + marks.width / 2, marks.y + marks.height / 2)
    const text = page.locator('#note-pop textarea')
    await text.pressSequentially('abc')
    await page.keyboard.press('s')
    await expect(text).toHaveValue('abcs')
    await page.keyboard.press('Delete')
    await page.keyboard.press('ControlOrMeta+z')
    await expect(text).not.toHaveValue('abcs')
    await text.fill('Kept')
    await page.keyboard.press('Enter') // a later write, so anything the keys saved would have landed first
    await expect.poll(() => page.locator('#note-list li').count()).toBe(1)
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(before)
  })
})

test('an outside change to the lists forgets the history; broken JSON disables all four', async () => {
  await withApp(async (page, dir) => {
    await cutInThree(page, dir)
    await expect(button(page, 'undo')).toBeEnabled()
    const file = join(dir, 'project.json')
    // Another key keeps the history.
    writeFileSync(file, JSON.stringify({ ...saved(dir), name: 'Renamed' }))
    await expect(page).toHaveTitle('Renamed - NexClip')
    await expect(button(page, 'undo')).toBeEnabled()
    writeFileSync(file, JSON.stringify({ ...saved(dir), scenes: [{ file: 'a.html', to: 2 }] }))
    await expect(strips(page)).toHaveCount(1)
    await expect.poll(() => enabled(page)).toEqual([])

    await clickAt(page, strips(page).first(), 0.5, 2)
    await expect(button(page, 'cut')).toBeEnabled()
    writeFileSync(file, '{ nope')
    await expect(page.locator('#stage .error')).toBeVisible()
    await expect.poll(() => enabled(page)).toEqual([])
  })
})

test('during an Export all four are disabled, and the keys do nothing', async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'nexclip-editing-out-')), 'out.mp4')
  await withApp(async (page, dir) => {
    await cutInThree(page, dir)
    await clickAt(page, strips(page).nth(1), 1.5)
    await expect.poll(() => enabled(page)).toEqual(['undo', 'cut', 'delete'])
    const before = readFileSync(join(dir, 'project.json'), 'utf8')
    await page.locator('#export').click()
    await expect(page.locator('#export-label')).toHaveText('Cancel')
    await expect.poll(() => enabled(page)).toEqual([])
    // The Scene holds Frame 30 of 90: the keys always arrive in the middle of the encode, however slow the machine.
    await expect(page.locator('#export-status')).toHaveText('Exporting 33%')
    for (const key of ['Delete', 's', 'ControlOrMeta+z']) await page.keyboard.press(key)
    await page.locator('#export').click() // Cancel
    // The cancel takes effect once the held Frame is drawn.
    await page.evaluate(() => (document.querySelector<HTMLIFrameElement>('iframe[data-scene="a.html"]')!.contentWindow as unknown as { openGate(): void }).openGate())
    await expect(page.locator('#export-status')).toHaveText('Export cancelled')
    await expect(button(page, 'undo')).toBeEnabled()
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(before)
  }, answerSave(out))
})

test('a narrow Timeline shows the edit buttons as icons; their tooltips say the action and key', async () => {
  await withApp(async (page) => {
    await expect(button(page, 'cut')).toHaveAttribute('title', /^Cut \(S\)$/)
    await expect(button(page, 'undo')).toHaveAttribute('title', /^Undo \((Ctrl\+|⌘)Z\)$/)
    await page.setViewportSize({ width: 1600, height: 900 })
    await expect(button(page, 'cut').locator('.label').first()).toBeVisible()
    await page.setViewportSize({ width: 1000, height: 700 })
    await expect(button(page, 'cut').locator('.label').first()).toBeHidden()
    await expect(button(page, 'cut')).toHaveAccessibleName('Cut')
  })
})

// Drags with the mouse from (x, y), dx px sideways.
async function dragBy(page: Page, x: number, y: number, dx: number) {
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x + dx, y, { steps: 8 })
  await page.mouse.up()
}
const pixelsPerSecond = async (page: Page, duration: number) => (await boxOf(page.locator('#tl-track'))).width / duration
// Drags a block by its left edge, middle or right edge.
async function dragBlock(page: Page, block: ReturnType<typeof strips>, at: 'left' | 'middle' | 'right', dx: number) {
  const b = await boxOf(block)
  await dragBy(page, at === 'left' ? b.x + 3 : at === 'right' ? b.x + b.width - 3 : b.x + b.width / 2, b.y + b.height / 2, dx)
}

test('drag a Scene piece to a new place; drag its right edge to trim and to restore; each drag is one undo step', async () => {
  await withApp(async (page, dir) => {
    await cutInThree(page, dir)
    const three = scenes(dir)
    const pps = await pixelsPerSecond(page, 3)
    await dragBlock(page, strips(page).nth(1), 'middle', -1.2 * pps)
    await expect.poll(() => scenes(dir)).toEqual([three[1], three[0], three[2]])
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => scenes(dir)).toEqual(three)

    await page.keyboard.press('ControlOrMeta+z')
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => scenes(dir)).toEqual(['a.html'])
    await expect(strips(page)).toHaveCount(1)
    await dragBlock(page, strips(page).first(), 'right', -pps)
    const to = () => (scenes(dir)[0] as { to?: number }).to
    await expect.poll(() => Math.abs((to() ?? 99) - 2)).toBeLessThanOrEqual(1 / 30 + 1e-6)
    await expect.poll(() => page.locator('#scrub').getAttribute('max').then((max) => Math.abs(Number(max) - (to()! - 1 / 30)))).toBeLessThan(1e-6)
    await dragBlock(page, strips(page).first(), 'right', 3 * (await pixelsPerSecond(page, to()!)))
    await expect.poll(() => scenes(dir)).toEqual(['a.html']) // the end is the Scene's end again: no to
    await page.keyboard.press('ControlOrMeta+z') // the one drag
    await expect.poll(() => Math.abs((to() ?? 99) - 2)).toBeLessThanOrEqual(1 / 30 + 1e-6)
  })
})

test('drag a sound: its left edge moves start and from together, its body only start', async () => {
  await withApp(async (page, dir) => {
    const pps = await pixelsPerSecond(page, 3)
    const sound = () => saved(dir).audio[0] as { start: number; from?: number; to?: number }
    await dragBlock(page, blocks(page).first(), 'left', pps)
    await expect.poll(() => sound().from ?? 0).toBeGreaterThan(0.9)
    expect(sound().from).toBeCloseTo(sound().start, 6)
    expect(Math.abs(sound().start - 1)).toBeLessThanOrEqual(1 / 30 + 1e-6)
    await expect(blocks(page).first()).toHaveAttribute('aria-valuenow', String(sound().start))
    const from = sound().from
    await dragBlock(page, blocks(page).first(), 'middle', -0.5 * pps)
    await expect.poll(() => Math.abs(sound().start - 0.5)).toBeLessThanOrEqual(1 / 30 + 1e-6)
    expect(sound().from).toBe(from)
    await expect(blocks(page).first()).toHaveAttribute('aria-valuenow', String(sound().start))
    await dragBlock(page, blocks(page).first(), 'right', -0.5 * pps)
    await expect.poll(() => Math.abs((sound().to ?? 99) - 2.5)).toBeLessThanOrEqual(1 / 30 + 1e-6)
  })
})

test('the ruler scrubs and edits nothing; in Note mode a drag across a Scene piece is a span Note, and moves nothing', async () => {
  await withApp(async (page, dir) => {
    await cutInThree(page, dir)
    const before = readFileSync(join(dir, 'project.json'), 'utf8')
    const [ruler, pps] = [await boxOf(page.locator('#ruler')), await pixelsPerSecond(page, 3)]
    await dragBy(page, ruler.x + 0.2 * pps, ruler.y + ruler.height / 2, 2 * pps)
    await expect.poll(async () => Number((await page.locator('#frame-no').textContent())!.slice(2))).toBeGreaterThanOrEqual(65)

    await page.keyboard.press('n')
    await dragBlock(page, strips(page).nth(1), 'middle', pps)
    await expect(page.locator('#note-pop')).toBeVisible()
    await page.locator('#note-pop textarea').fill('Across')
    await page.keyboard.press('Enter')
    await expect(page.locator('#note-lane .span')).toHaveCount(1)
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(before)
  })
})

test('a broken Scene’s piece can be moved, but its edges do nothing', async () => {
  await withApp(async (page, dir) => {
    const file = join(dir, 'project.json')
    writeFileSync(file, JSON.stringify({ ...saved(dir), scenes: ['a.html', 'gone.html'] }))
    await expect(strips(page).nth(1).locator('.badge')).toBeVisible()
    const before = readFileSync(file, 'utf8')
    const pps = await pixelsPerSecond(page, 4)
    await dragBlock(page, strips(page).nth(1), 'right', -0.5 * pps)
    await dragBlock(page, strips(page).nth(1), 'left', 0.5 * pps)
    // A move is the next write: had an edge written, the file would differ from the order alone.
    await dragBlock(page, strips(page).nth(1), 'middle', -3.5 * pps)
    await expect.poll(() => scenes(dir)).toEqual(['gone.html', 'a.html'])
    await page.keyboard.press('ControlOrMeta+z')
    await expect.poll(() => scenes(dir)).toEqual(['a.html', 'gone.html'])
    await expect(button(page, 'undo')).toBeDisabled() // the edge drags left no step behind
    expect(JSON.parse(before).scenes).toEqual(['a.html', 'gone.html'])
  })
})

test('a save landing while a Scene piece is dragged keeps the drag; an outside change to the lists drops it', async () => {
  await withApp(async (page, dir) => {
    await cutInThree(page, dir)
    const b = await boxOf(strips(page).nth(2))
    const pps = await pixelsPerSecond(page, 3)
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x - pps, b.y + b.height / 2, { steps: 4 })
    const file = join(dir, 'project.json')
    writeFileSync(file, JSON.stringify({ ...saved(dir), scenes: ['a.html'] }))
    await expect(page.locator('#scene-list li')).toHaveCount(1) // the save landed mid-drag
    await expect(strips(page)).toHaveCount(3) // the held block is not replaced
    await page.mouse.up()
    await expect(strips(page)).toHaveCount(1)
    expect(scenes(dir)).toEqual(['a.html'])
  })
})

test('an Export started while an undone Scene is still opening waits for it, and has all of it', async () => {
  const dir = project()
  writeFileSync(join(dir, 'a.html'), '<canvas id="c" width="1080" height="1080"></canvas><script>window.TOTAL = 3; window.renderAt = () => {}</script>') // no Export gate
  // Opens slowly, but only once armed: its canvas and TOTAL are there at once, window.ready 3 s later.
  writeFileSync(
    join(dir, 'slow.html'),
    `<canvas id="c" width="1080" height="1080"></canvas><script>
      window.TOTAL = 1
      window.renderAt = () => {}
      window.ready = new Promise((done) => setTimeout(done, parent.slow ? 3000 : 0))
    </script>`,
  )
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ size: { w: 1080, h: 1080 }, fps: 30, scenes: ['a.html', 'slow.html'] }))
  const outDir = mkdtempSync(join(tmpdir(), 'nexclip-editing-out-'))
  const out = join(outDir, 'out.mp4')
  const { app, page } = await launch({ project: dir, onLaunch: answerSave(out) })
  try {
    await clickAt(page, strips(page).nth(1), 3.5, 4)
    await page.keyboard.press('Delete')
    await expect.poll(() => scenes(dir)).toEqual(['a.html'])
    await expect(button(page, 'undo')).toBeEnabled()
    await page.evaluate(() => ((window as unknown as { slow: boolean }).slow = true))
    await button(page, 'undo').click()
    await page.waitForFunction(() => document.querySelector<HTMLIFrameElement>('iframe[data-scene="slow.html"]')?.contentDocument?.querySelector('canvas#c'))
    await page.locator('#export').click()
    await expect(page.locator('#export-status')).toHaveText(/^(Exported |.*not open|Export failed)/, { timeout: 90_000 })
    await expect(page.locator('#export-status')).toHaveText(/^Exported /)
    expect(Number(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out], { encoding: 'utf8', timeout: 30_000 }).trim())).toBe(120)
  } finally {
    await app.close()
    for (const d of [dir, outDir]) rmSync(d, { recursive: true, force: true, maxRetries: 10 })
  }
})

test('S and Delete leave the Timeline alone while the keyboard is in the Notes or Files panel or on the Note popover', async () => {
  await withApp(async (page, dir) => {
    await cutInThree(page, dir)
    const before = readFileSync(join(dir, 'project.json'), 'utf8')
    await clickAt(page, strips(page).nth(1), 1.5)
    await expect.poll(() => enabled(page)).toEqual(['undo', 'cut', 'delete'])
    // The Notes and Files panels' own buttons, then the Note popover's.
    for (const focus of ['#hide-done', '#files button >> nth=0', '#note-cancel']) {
      if (focus === '#note-cancel') {
        await page.keyboard.press('n')
        const marks = await boxOf(page.locator('#marks'))
        await page.mouse.click(marks.x + marks.width / 2, marks.y + marks.height / 2)
      }
      await page.locator(focus).focus()
      await expect(page.locator(focus)).toBeFocused()
      await page.keyboard.press('s')
      await page.keyboard.press('Delete')
    }
    await page.locator('#note-cancel').click()
    // From the player's buttons the keys still edit; this write comes after anything the keys above would have saved.
    await clickAt(page, strips(page).nth(1), 1.5)
    await page.locator('#fwd').focus()
    expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(before)
    await page.keyboard.press('Delete')
    await expect.poll(() => scenes(dir)).toEqual(MIDDLE_GONE)
  })
})
