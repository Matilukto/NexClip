import { expect, test, type Page } from '@playwright/test'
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
    for (const key of ['Delete', 's', 'ControlOrMeta+z']) await page.keyboard.press(key)
    await page.locator('#export').click() // Cancel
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
