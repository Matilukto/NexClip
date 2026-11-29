import { expect, test, type Page } from '@playwright/test'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { boxOf } from './box'
import { answerSave, launch } from './launch'
import { scenePixel } from './scene-pixel'
import { wav } from './wav'

const RGB = { red: [255, 0, 0], green: [0, 255, 0], blue: [0, 0, 255] }

// One 3 s Scene, size x size: red in second 0, green in second 1, blue in second 2. It follows ?scale= (ADR 0001).
const SCENE = (size: number) => `<canvas id="c"></canvas><script>
  const k = Number(new URLSearchParams(location.search).get('scale') ?? 1)
  const c = document.getElementById('c')
  c.width = c.height = 2 * Math.round((${size} * k) / 2)
  const g = c.getContext('2d')
  window.TOTAL = 3
  window.renderAt = (t) => { g.fillStyle = ['#ff0000', '#00ff00', '#0000ff'][Math.min(2, Math.floor(t + 1e-6))]; g.fillRect(0, 0, c.width, c.height) }
</script>`

function project(size: number, scenes: unknown[]) {
  const dir = mkdtempSync(join(tmpdir(), 'nexclip-pieces-'))
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ size: { w: size, h: size }, fps: 30, scenes }))
  writeFileSync(join(dir, 'a.html'), SCENE(size))
  return dir
}
const remove = (...dirs: string[]) => dirs.forEach((d) => rmSync(d, { recursive: true, force: true, maxRetries: 10 }))

// #scrub is not shown: set it as its own input would.
const seek = (page: Page, t: number) => page.locator('#scrub').evaluate((el, v) => ((el as HTMLInputElement).value = v, el.dispatchEvent(new Event('input'))), String(t))
const lengths = (page: Page) => page.locator('#scene-list .eyebrow').allTextContents()
const frames = (out: string) =>
  Number(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', out], { encoding: 'utf8', timeout: 30_000 }).trim())
const pixelAt = (out: string, n: number) => [
  ...execFileSync('ffmpeg', ['-v', 'error', '-i', out, '-vf', `select=eq(n\\,${n}),crop=2:2:0:0`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { timeout: 30_000 }).subarray(0, 3),
]
// Loudest sample in dBFS between two times of the file's sound; -Infinity for digital silence.
const loudest = (out: string, from: number, to: number) => {
  const { stderr } = spawnSync('ffmpeg', ['-hide_banner', '-i', out, '-map', '0:a', '-af', `atrim=${from}:${to},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8', timeout: 30_000 })
  return Number(/max_volume: (\S+) dB/.exec(stderr)![1].replace('-inf', '-Infinity'))
}
const near = (px: number[], rgb: number[]) => px.every((v, i) => Math.abs(v - rgb[i]) < 40)

// At 1080x1080 the default Export is the Design size, drawn by the viewer's own pages; at 100x100 each Scene opens again.
for (const size of [100, 1080]) {
  test(`a Scene cut in two pieces plays and exports only what is kept (${size}x${size})`, async () => {
    const dir = project(size, [{ file: 'a.html', to: 1 }, { file: 'a.html', from: 2 }])
    const outDir = mkdtempSync(join(tmpdir(), 'nexclip-pieces-out-'))
    const out = join(outDir, 'out.mp4')
    const scene = readFileSync(join(dir, 'a.html'))
    const { app, page } = await launch({ project: dir, onLaunch: answerSave(out) })
    try {
      await expect.poll(() => lengths(page)).toEqual(['1.00s · 30 F', '1.00s · 30 F'])
      await seek(page, 1.5)
      await expect.poll(() => scenePixel(page)).toEqual(RGB.blue)
      await seek(page, 0.5)
      await expect.poll(() => scenePixel(page)).toEqual(RGB.red)

      await page.locator('#export').click()
      await expect(page.locator('#export-status')).toHaveText(/^Exported /, { timeout: 90_000 })
      expect(frames(out)).toBe(60)
      for (const [frame, rgb] of [[15, RGB.red], [29, RGB.red], [30, RGB.blue], [45, RGB.blue]] as const)
        expect(near(pixelAt(out, frame), rgb), `Frame ${frame}`).toBe(true)
      expect(readFileSync(join(dir, 'a.html'))).toEqual(scene)
    } finally {
      await app.close()
      remove(dir, outDir)
    }
  })
}

test('a piece that starts past its Scene end shows an error and blocks Export; the other piece plays', async () => {
  const dir = project(100, [{ file: 'a.html', to: 1 }, { file: 'a.html', from: 5 }])
  const { app, page } = await launch({ project: dir })
  try {
    await expect(page.locator('#scene-list li').nth(1).locator('.badge')).toBeVisible()
    await expect(page.locator('#scene-list li').nth(0).locator('.badge')).toBeHidden()
    await seek(page, 1.5)
    await expect(page.locator('#stage .error')).toContainText('starts at 5s, but the Scene is only 3s long')
    await seek(page, 0.5)
    await expect(page.locator('#stage .error')).toHaveCount(0)
    await expect.poll(() => scenePixel(page)).toEqual(RGB.red)
    await page.locator('#export').click()
    await expect(page.locator('#export-status')).toContainText('starts at 5s')
    await expect(page.locator('#export')).toBeEnabled()
  } finally {
    await app.close()
    remove(dir)
  }
})

test('a Note on a part cut from the video keeps its list row, with no Timeline marker and no pin', async () => {
  const dir = project(100, [{ file: 'a.html', to: 1 }, { file: 'a.html', from: 2 }])
  const note = (n: number, sceneTime: number) => ({ n, text: `Note at ${sceneTime}`, done: false, scene: 'a.html', sceneTime, time: sceneTime, frame: sceneTime * 30, point: { x: 50, y: 50 }, created: '2026-11-30T00:00:00Z', updated: '2026-11-30T00:00:00Z' })
  writeFileSync(join(dir, 'notes.json'), JSON.stringify({ version: 1, next: 3, notes: [note(1, 1.5), note(2, 2.5)] }))
  const { app, page } = await launch({ project: dir })
  try {
    const rows = page.locator('#note-list li')
    await expect(rows).toHaveCount(2)
    await expect(rows.nth(0)).toContainText('cut from video')
    await expect(rows.nth(1)).not.toContainText('cut from video')
    await expect(page.locator('#note-lane button')).toHaveCount(1) // only Note 2, at Project time 1.5
    await expect(page.locator('#note-lane button')).toHaveAttribute('aria-label', 'Note 2')
    await seek(page, 1.5)
    await expect(page.locator('#marks .pin')).toHaveCount(1) // Note 2's, on its Frame in the second piece
    await seek(page, 0.5)
    await expect(page.locator('#marks .pin')).toHaveCount(0)
  } finally {
    await app.close()
    remove(dir)
  }
})

test("a cut sound shows and exports only its kept part", async () => {
  const dir = project(100, ["a.html"])
  const outDir = mkdtempSync(join(tmpdir(), "nexclip-pieces-out-"))
  const out = join(outDir, "out.mp4")
  // 3 s of tone, of which the second second plays, from the start of the 3 s video.
  writeFileSync(join(dir, "tone.wav"), wav(3))
  writeFileSync(join(dir, "project.json"), JSON.stringify({ size: { w: 100, h: 100 }, fps: 30, scenes: ["a.html"], audio: [{ file: "tone.wav", start: 0, from: 1, to: 2 }] }))
  const { app, page } = await launch({ project: dir, onLaunch: answerSave(out) })
  try {
    await expect(page.locator("#lanes .lane > svg")).toHaveCount(1)
    const [lane, track] = [await boxOf(page.locator("#lanes .lane")), await boxOf(page.locator("#tl-track"))]
    expect(Math.abs(lane.width - track.width / 3)).toBeLessThan(2)
    await page.locator("#export").click()
    await expect(page.locator("#export-status")).toHaveText(/^Exported /, { timeout: 90_000 })
    expect(loudest(out, 0.1, 0.9)).toBeGreaterThan(-30)
    expect(loudest(out, 1.2, 2.9)).toBeLessThan(-60)
  } finally {
    await app.close()
    remove(dir, outDir)
  }
})
