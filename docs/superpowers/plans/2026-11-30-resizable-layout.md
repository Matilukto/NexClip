# Resizable Layout Implementation Plan (Stage 1 of 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner sets the Timeline height and side panel widths, and many sound rows scroll instead of squeezing the preview.

**Architecture:** A pure module decides panel sizes from the saved sizes and the room available. A small DOM module draws three dividers and applies the result as CSS variables on `main`. The Timeline's ruler, Note lane and Scene strip stay put while sound rows scroll.

**Tech Stack:** Electron, plain TypeScript, CSS, Vitest, Playwright `_electron`.

**Spec:** `docs/superpowers/specs/2026-11-30-resize-and-editing-design.md` (Stage 1)

## Global Constraints

- Left column 180 to 420 px (default 240). Notes 240 to 480 px (default 290).
- The preview column keeps at least 390 px of width. The preview window keeps at least 300 px of height.
- The Timeline never hides its title bar, ruler, Note markers or Scene strip.
- Until dragged, the Timeline fits its content, up to 40% of the editor's height.
- A smaller window shrinks panels to fit; saved sizes return when there is room.
- Sizes apply to every Project. Double-click a divider restores its default. Dividers work with arrow keys.
- Failing test first. Smallest change that does the job. Read `docs/design/look.md` and `docs/agents/e2e.md` first.
- Every colour comes from `src/renderer/styles/tokens.css`. No new colours.
- `CODING_STANDARDS.md`: prove each new assertion red first.

## Review Focus

1. Window shrunk to 1000 x 700 with large saved sizes: every limit holds and nothing scrolls sideways. (Task 1, Task 2)
2. Saved sizes that are corrupt, not numbers or out of range: ignored or clamped, never a broken layout. (Task 1)
3. Set-up state and no Project: no Timeline divider, no stray gap. (Task 2)
4. Eight sound rows, then focus the last one by keyboard: it scrolls into view under the fixed top area. (Task 3)
5. Dragging a divider with the pointer over the Scene `iframe`: the drag keeps going (pointer capture). (Task 2)

## File Structure

| File | Responsibility |
|---|---|
| Create `src/renderer/layout/sizes.ts` | Pure rules: parse saved sizes, apply limits |
| Create `src/renderer/layout/sizes.test.ts` | Tests for the rules |
| Create `src/renderer/layout/dividers.ts` | Draw dividers, handle pointer and keys, save, apply CSS variables |
| Create `src/e2e/resize.e2e.ts` | The behaviour in the built app |
| Modify `src/renderer/index.html` | Three divider elements; a wrapper `.tl-head` |
| Modify `src/renderer/styles/app.css` | Grid reads variables; Timeline scrolls |
| Modify `src/renderer/main.ts` | Call `wireDividers`; keep a focused sound row visible |

---

### Task 0: Starting point (done)

Git, dependencies and a test baseline were set up before this plan. Create the branch: `git switch -c feat/resizable-layout`.

---

### Task 1: Size rules

**Files:**
- Create: `src/renderer/layout/sizes.ts`
- Test: `src/renderer/layout/sizes.test.ts`

**Interfaces:**
- Produces:
  - `type Sizes = { side?: number; notes?: number; timeline?: number }` (px; missing means default)
  - `const LIMITS = { side: { min: 180, max: 420, def: 240 }, notes: { min: 240, max: 480, def: 290 }, centerMin: 390, previewMin: 300, gap: 16 }`
  - `parseSizes(raw: string | null): Sizes`
  - `fitSizes(saved: Sizes, room: { w: number; h: number }, timelineMin: number): { side: number; notes: number; timeline: number | null }` where `room` is `main`'s content box and `timeline: null` means automatic.

- [ ] **Step 1: Write the failing test**

```ts
import { describe, expect, it } from 'vitest'
import { fitSizes, parseSizes } from './sizes'

describe('parseSizes', () => {
  it('keeps finite positive numbers and drops everything else', () => {
    expect(parseSizes('{"side":300,"notes":"wide","timeline":-4,"x":1}')).toEqual({ side: 300 })
    for (const bad of [null, '', '{ nope', 'null', '[1]', '7']) expect(parseSizes(bad), String(bad)).toEqual({})
  })
})

describe('fitSizes', () => {
  const big = { w: 1855, h: 900 }
  it('gives defaults, with an automatic Timeline', () => {
    expect(fitSizes({}, big, 200)).toEqual({ side: 240, notes: 290, timeline: null })
  })
  it('holds each panel inside its limits', () => {
    expect(fitSizes({ side: 10, notes: 9000 }, big, 200)).toMatchObject({ side: 180, notes: 480 })
  })
  it('shrinks Notes, then the left column, to keep the preview column 390 px wide', () => {
    // 952 is main's content width in the smallest window, 1000 px.
    expect(fitSizes({ side: 420, notes: 480 }, { w: 952, h: 600 }, 200)).toMatchObject({ side: 290, notes: 240 })
    expect(fitSizes({}, { w: 952, h: 600 }, 200)).toMatchObject({ side: 240, notes: 290 })
  })
  it('keeps the preview 300 px tall and the Timeline no shorter than its fixed rows', () => {
    expect(fitSizes({ timeline: 900 }, { w: 952, h: 600 }, 200).timeline).toBe(284) // 600 - 16 - 300
    expect(fitSizes({ timeline: 20 }, big, 200).timeline).toBe(200)
    expect(fitSizes({ timeline: 900 }, { w: 952, h: 400 }, 200).timeline).toBe(200) // fixed rows win
  })
  it('does not change what was saved', () => {
    const saved = { side: 420 }
    fitSizes(saved, { w: 952, h: 600 }, 200)
    expect(saved).toEqual({ side: 420 })
  })
})
```

- [ ] **Step 2: Run it and see it fail** — `npx vitest run src/renderer/layout/sizes.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement `parseSizes` and `fitSizes`.** Clamp each width to its limits. If `room.w - side - notes - 2 * gap < centerMin`, take the excess from `notes` down to its min, then from `side` down to its min. Timeline: `max(timelineMin, min(saved.timeline, room.h - gap - previewMin))`.
- [ ] **Step 4: Run it again** → PASS.
- [ ] **Step 5: Commit** — `git add src/renderer/layout && git commit -m "feat: panel size rules"`

---

### Task 2: Dividers

**Files:**
- Create: `src/renderer/layout/dividers.ts`, `src/e2e/resize.e2e.ts`
- Modify: `src/renderer/index.html` (inside `<main id="main">`), `src/renderer/styles/app.css:172` and `:385`, `src/renderer/main.ts`

**Interfaces:**
- Consumes: `fitSizes`, `parseSizes`, `Sizes`, `LIMITS`.
- Produces: `wireDividers(main: HTMLElement): void`. Elements `#split-side`, `#split-notes`, `#split-timeline`, each `role="separator"`, `tabindex="0"`, with `aria-label` "Left column width", "Notes width", "Timeline height", `aria-orientation`, `aria-valuenow`, `aria-valuemin`, `aria-valuemax`. CSS variables `--side-w`, `--notes-w`, `--timeline-h` on `main`. Saved under `localStorage` key `nexclip-layout` as JSON `Sizes`.

- [ ] **Step 1: Write the failing e2e tests** in `src/e2e/resize.e2e.ts`, launching through `launch()`.

```ts
import { expect, test, type Page } from '@playwright/test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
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
const box = async (page: Page, s: string) => (await page.locator(s).boundingBox())!
async function drag(page: Page, s: string, dx: number, dy: number) {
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
    await drag(page, '#split-side', 60, 0)
    await expect.poll(async () => Math.round((await box(page, '.side')).width)).toBe(300)
    await drag(page, '#split-notes', -60, 0)
    await expect.poll(async () => Math.round((await box(page, '.notes')).width)).toBe(350)
    const before = (await box(page, '#timeline')).height
    await drag(page, '#split-timeline', 0, -80) // up, across the Scene iframe: the drag must not be lost
    await expect.poll(async () => Math.abs((await box(page, '#timeline')).height - before - 80)).toBeLessThanOrEqual(1)

    await page.locator('#split-side').focus()
    await page.keyboard.press('ArrowRight')
    await expect.poll(async () => Math.round((await box(page, '.side')).width)).toBe(310)
    await page.locator('#split-notes').dblclick()
    await expect.poll(async () => Math.round((await box(page, '.notes')).width)).toBe(290)

    await run.app.close()
    run = await launch({ project: dir, userData: user })
    await run.page.setViewportSize({ width: 1440, height: 900 })
    await expect.poll(async () => Math.round((await box(run.page, '.side')).width)).toBe(310)
  } finally {
    await run.app.close()
    for (const d of [dir, user]) rmSync(d, { recursive: true, force: true, maxRetries: 10 })
  }
})

test('large sizes shrink to fit 1000x700 and come back when there is room', async () => {
  const dir = project(1)
  const { app, page } = await launch({ project: dir })
  try {
    await page.setViewportSize({ width: 1800, height: 1000 })
    await drag(page, '#split-side', 600, 0)
    await drag(page, '#split-notes', -600, 0)
    await page.setViewportSize({ width: 1000, height: 700 })
    await expect(async () => {
      expect((await box(page, '#view')).width).toBeGreaterThanOrEqual(389)
      expect((await box(page, '#view')).height).toBeGreaterThanOrEqual(299)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    }).toPass({ timeout: 5000 })
    await page.setViewportSize({ width: 1800, height: 1000 })
    await expect.poll(async () => Math.round((await box(page, '.side')).width)).toBe(420)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 })
  }
})

test('no Timeline divider in Set-up state', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'nexclip-resize-empty-'))
  const { app, page } = await launch({ project: dir, waitForExport: false })
  try {
    await expect(page.locator('#tl-waiting')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('#split-timeline')).toBeHidden()
    await expect(page.locator('#split-side')).toBeVisible()
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 })
  }
})
```

- [ ] **Step 2: Run and see them fail** — `npx electron-vite build && npx playwright test src/e2e/resize.e2e.ts` → FAIL (no `#split-side`).
- [ ] **Step 3: Implement `wireDividers`.**
  - Dividers are absolutely positioned children of `main` (give `main` `position: relative`), 8 px hit area centred in the 16 px gap, a visible line only on hover and focus using `--accent`.
  - Grid: `grid-template-columns: var(--side-w, 240px) minmax(0, 1fr) var(--notes-w, 290px)`; second row `var(--timeline-h, auto)`. Unset Timeline: `max-height: max(40%-of-main, timelineMin)`.
  - `timelineMin` is measured: Timeline height minus `.lanes` height.
  - Refit on `ResizeObserver(main)` and when `#timeline` or `#tl-scroll` changes `hidden`.
  - Pointer: `setPointerCapture`. Keys: arrows along the divider's axis move 10 px, 50 px with Shift; call `preventDefault` and `stopPropagation` so the transport does not step Frames.
  - Double-click deletes that key from the saved sizes.
  - Wrap `localStorage` reads and writes in `try`.
  - `[hidden]` must still hide each element (`styles/hidden.test.ts`).
- [ ] **Step 4: Run again** → PASS. Then `npm test && npx playwright test src/e2e/layout.e2e.ts src/e2e/files.e2e.ts` → PASS.
- [ ] **Step 5: Commit** — `git add src && git commit -m "feat: draggable panel dividers"`

---

### Task 3: Sound rows scroll

**Files:**
- Modify: `src/renderer/index.html:186-192`, `src/renderer/styles/app.css:385-401` and `:476`, `src/renderer/main.ts` (`wireTimeline`)
- Test: `src/e2e/resize.e2e.ts`

**Interfaces:**
- Consumes: Task 2's Timeline height.
- Produces: `<div class="tl-head">` wrapping `#ruler`, `#note-lane` and `#strips` inside `#tl-track`. `#tl-scroll` scrolls both ways.

- [ ] **Step 1: Add the failing test**

```ts
test('eight sound rows scroll under a fixed ruler and Scene strip; the preview keeps its room', async () => {
  const dir = project(8)
  const { app, page } = await launch({ project: dir })
  try {
    for (const size of [{ width: 1000, height: 700 }, { width: 1440, height: 900 }]) {
      await page.setViewportSize(size)
      await expect.poll(async () => (await box(page, '#view')).height).toBeGreaterThanOrEqual(299)
    }
    await page.setViewportSize({ width: 1000, height: 700 })
    const strip = (await box(page, '#strips')).y
    const last = page.locator('#lanes > div').nth(7).locator('.lane')
    await last.focus() // the keyboard's way in
    await expect(last).toBeInViewport({ ratio: 1 })
    expect(Math.abs((await box(page, '#strips')).y - strip)).toBeLessThanOrEqual(1)
    const [row, head] = [(await last.boundingBox())!, await box(page, '.tl-head')]
    expect(row.y).toBeGreaterThanOrEqual(head.y + head.height - 1)
    const [playhead, view] = [await box(page, '#playhead'), await box(page, '#tl-scroll')]
    expect(playhead.y + playhead.height).toBeGreaterThanOrEqual(view.y + view.height - 24)
  } finally {
    await app.close()
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 })
  }
})
```

- [ ] **Step 2: Run and see it fail** → FAIL (`.tl-head` missing).
- [ ] **Step 3: Implement.** `.timeline` is a column flex box with `min-height: 0`; `.tl-scroll` takes the rest with `overflow-y: auto; scrollbar-gutter: stable`. `.tl-head` is `position: sticky; top: 0` with an opaque `--panel` background (`--panel-2` in Glass). `.playhead` and `.drop-at` sit above it and stay as tall as the visible area. Give `.lanes .lane` `scroll-margin-top` equal to the head's height, and call `scrollIntoView({ block: 'nearest' })` on focus. The lane code focuses with `preventScroll: true`: keep that for pointer presses.
- [ ] **Step 4: Run again** → PASS. Then `npx playwright test src/e2e/timeline-motion.e2e.ts src/e2e/audio.e2e.ts src/e2e/notes.e2e.ts src/e2e/multi-scene.e2e.ts` → PASS.
- [ ] **Step 5: Look at it.** Add the states "eight sounds at 1000x700" and "dividers moved" to `scripts/shot-states.mjs`, run `npm run shot:states -- .scratch/shots`, and open every PNG. Check all themes for the fixed top area.
- [ ] **Step 6: Full check and commit** — `npm run typecheck && npm test && npm run e2e` → PASS. `git add src scripts && git commit -m "feat: sound rows scroll in a resizable Timeline"`

- [ ] **Step 7: Hand to the owner.** The owner tries it with `npm run dev` before Stage 2 begins.

---

### Task 4: Notes actions are never cut off

Added on the owner's request: at the default Notes width, a Note's Delete button is clipped and the list scrolls
sideways.

**Files:**
- Modify: `src/renderer/styles/app.css` (`.notes`, `#note-list`, `.notes .acts`)
- Test: `src/e2e/resize.e2e.ts`

**Interfaces:**
- Consumes: Task 2's Notes width (240 to 480 px).

- [ ] **Step 1: Add the failing test.** A Project whose `notes.json` holds one done and one open point Note. At window
  width 1000 and Notes widths 240 (drag `#split-notes` right) and 290 (double-click it): `#note-list` has
  `scrollWidth <= clientWidth`, and every `.notes .acts button` lies inside `#note-list`'s left and right edges.
- [ ] **Step 2: Run** `npx electron-vite build && npx playwright test src/e2e/resize.e2e.ts` → FAIL.
- [ ] **Step 3: Implement** in CSS only, so the buttons fit or wrap within the panel at every allowed width.
- [ ] **Step 4: Run** it again, then `npx playwright test src/e2e/notes.e2e.ts src/e2e/layout.e2e.ts` → PASS.
- [ ] **Step 5: Commit** `fix: Notes actions stay inside the panel`
