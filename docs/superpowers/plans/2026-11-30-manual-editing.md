# Manual Editing Implementation Plan (Stage 2 of 2)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The owner cuts, deletes, trims and moves Scene and sound pieces in NexClip, with preview and Export matching.

**Architecture:** `project.json` records which part of each Scene and sound to play. One pure layout turns those pieces into Frames for both the viewer and Export. Pure edit functions produce new lists; main saves them only if the disk still matches what the edit started from. Scene pages and sound files are never changed.

**Tech Stack:** Electron, plain TypeScript, CSS, mediabunny, ffmpeg, Vitest, Playwright `_electron`.

**Spec:** `docs/superpowers/specs/2026-11-30-resize-and-editing-design.md` (Stage 2)

**Start after:** `2026-11-30-resizable-layout.md` is merged. Line numbers in `main.ts` will have moved by then: find code by name.

## Global Constraints

- Existing Projects open and play as before. Both new `project.json` forms are optional.
- A cut never changes or deletes a Scene file or sound file.
- Preview and Export use the same piece layout. The Scene contract (ADR 0001) does not change.
- `from` is 0 or more; `to` is greater than `from`. No `from` means the beginning; no `to` means the end.
- The app writes whole-Frame times, and a plain file name for a Scene piece with neither value.
- Frame rule for Scene pieces: first Frame at or after the time, for both `from` and `to`.
- A piece is never shorter than one Frame, and never goes past its source's ends. The last Scene piece can't be deleted.
- Shortcuts: S cut, Delete delete, Ctrl+Z undo, Ctrl+Y or Ctrl+Shift+Z redo; Cmd on a Mac. None while typing.
- Buttons are disabled when unavailable, during Export, while Scenes load and while `project.json` has an error.
- Never overwrite an outside change to `project.json`.
- Not in scope: transitions, speed, volume controls, fades, freeze frame, Video file sound, linked sound, duplicating pieces.
- Failing test first. Prove each new assertion red first (`CODING_STANDARDS.md`). Read `docs/design/look.md` and `docs/agents/e2e.md`.
- Icons only through `src/renderer/icons.ts`.
- Don't read `src/renderer/notes/notes-ui.ts` whole: search it, or read the lines you need.

## Review Focus

1. Claude shortens a Scene under a piece that now starts past its end: that piece shows an error, blocks Export, can be deleted, and the others play. (Task 2)
2. Claude writes `project.json` while the owner is editing: the owner's edit is refused with a message, Claude's version stays. (Task 5)
3. A sound piece loses its `to` after undo or a trim restore, but the player keeps the old value: it must play to the end again. (Task 4)
4. Rapid edits (Delete, then Ctrl+Z twice, fast): saves land in order and none refuses another. (Task 5, Task 7)
5. Ctrl+Z while typing a Note: only the text is undone, the Timeline is untouched. (Task 7)

## File Structure

| File | Responsibility |
|---|---|
| Modify `src/renderer/viewer/project.ts` | Parse and write the new forms |
| Modify `src/renderer/viewer/scene-layout.ts` | Pieces to Frames; where a Note now sits |
| Modify `src/renderer/export/draw-each-frame.ts` | Start a piece at its first Frame |
| Modify `src/renderer/viewer/audio.ts`, `src/main/mix.ts` | Play and mix only the kept part of a sound |
| Create `src/renderer/timeline/edits.ts` | Pure cut, delete, trim, move |
| Create `src/renderer/timeline/history.ts` | Undo and redo |
| Modify `src/main/project-files.ts`, `src/main/index.ts`, `src/preload/index.ts`, `src/renderer/bridge.ts` | Safe saving |
| Create `src/renderer/timeline/timeline-ui.ts` | Timeline drawing and interaction, moved out of `main.ts` |
| Modify `src/renderer/main.ts` | Wire pieces, edits and saving |
| Modify `skills/nexclip/*.md`, `GLOSSARY.md`; create `docs/adr/0008-app-writes-timeline.md` | Claude and docs |

---

### Task 1: Move the Timeline into its own file

A pure move, so later diffs are readable. Branch first: `git switch -c feat/manual-editing`.

**Files:** Create `src/renderer/timeline/timeline-ui.ts`. Modify `src/renderer/main.ts`.

**Interfaces:**
- Produces: `wireTimeline(fps, tr, audio)` exported from `timeline-ui.ts` with its current signature and return value, plus its `Strip` type and constants.

- [ ] **Step 1:** Run `npm run typecheck && npm test && npm run e2e` → PASS (the baseline this move must keep).
- [ ] **Step 2:** Move `wireTimeline`, `Strip`, `PLAYHEAD_HALF` and `WAVE_PER_SECOND`. No behaviour change. Update comments that name `main.ts` (`app.css` near `.playhead`).
- [ ] **Step 3:** Run the same command → PASS.
- [ ] **Step 4:** Commit: `refactor: move the Timeline into its own file`

---

### Task 2: Scene pieces in project.json, the viewer and Export

One task because a piece the parser accepts must also play and export.

**Files:**
- Modify: `viewer/project.ts`, `viewer/project.test.ts`, `viewer/scene-layout.ts`, `viewer/scene-layout.test.ts`, `export/draw-each-frame.ts`, `export/draw-each-frame.test.ts`, `main.ts`
- Test: create `src/e2e/pieces.e2e.ts`

**Interfaces:**
- Produces:
  - `type ScenePiece = { file: string; from?: number; to?: number }`; `Project.scenes: ScenePiece[]` (always objects once parsed)
  - `type Audio = { file: string; start: number; volume: number; from?: number; to?: number }`
  - `serializeScene(p: ScenePiece): string | ScenePiece`
  - `pieceFrames(p: ScenePiece, total: number, fps: number): { first: number; count: number; error?: string }`
  - `sceneLayout(reported: (ScenePiece & { total?: number; error?: string })[], fps)`: `total` is the whole Scene's length. `rows()` gives `{ file, start, end, len, first, error }` with `len` the piece's length and `first` its first source Frame. `locate(t)` returns the source `sceneTime`.
  - Export scene: `{ total: number; first?: number; renderAt }` where `total` is the piece's length.

- [ ] **Step 1: Write the failing tests**

```ts
// project.test.ts: replace 'rejects Scenes that are not file names'
const base = { size: { w: 200, h: 200 } }
it('reads whole Scenes and Scene pieces', () => {
  expect(parseProject({ ...base, scenes: ['a.html', { file: 'a.html', from: 4 }] }).scenes).toEqual([{ file: 'a.html' }, { file: 'a.html', from: 4 }])
})
it('rejects bad pieces, naming the key', () => {
  for (const [piece, msg] of [
    [{}, /scenes\[0\]\.file/], [{ file: '' }, /scenes\[0\]\.file/], [{ file: '../a.html' }, /inside the Project/],
    [{ file: 'a.html', from: -1 }, /scenes\[0\]\.from/], [{ file: 'a.html', from: '1' }, /scenes\[0\]\.from/],
    [{ file: 'a.html', from: 2, to: 2 }, /scenes\[0\]\.to/], [{ file: 'a.html', to: Infinity }, /scenes\[0\]\.to/], [7, /scenes\[0\]/],
  ] as const) expect(() => parseProject({ ...base, scenes: [piece] }), JSON.stringify(piece)).toThrow(msg)
})
it('reads sound from and to', () => {
  const audio = [{ file: 'm.mp3', start: 5, from: 8, to: 9 }]
  expect(parseProject({ ...base, scenes: ['a.html'], audio }).audio).toEqual([{ ...audio[0], volume: 1 }])
  expect(() => parseProject({ ...base, scenes: ['a.html'], audio: [{ ...audio[0], to: 8 }] })).toThrow(/audio\[0\]\.to/)
})
it('writes a whole Scene as its file name', () => {
  expect([serializeScene({ file: 'a.html' }), serializeScene({ file: 'a.html', to: 2 })]).toEqual(['a.html', { file: 'a.html', to: 2 }])
})

// scene-layout.test.ts
it('pieces that meet never repeat or skip a Frame', () => {
  const at = 1.234
  const a = pieceFrames({ file: 'a', to: at }, 3, 30)
  const b = pieceFrames({ file: 'a', from: at }, 3, 30)
  expect([a.first, a.count, b.first, b.count]).toEqual([0, 38, 38, 52])
})
it('a to past the end stops at the end; a from at or past it is an error', () => {
  expect(pieceFrames({ file: 'a', to: 9 }, 2, 30)).toEqual({ first: 0, count: 60 })
  expect(pieceFrames({ file: 'a', from: 2 }, 2, 30).error).toMatch(/starts at 2s/)
  expect(pieceFrames({ file: 'a' }, 0, 30).error).toBeUndefined() // an empty whole Scene is not a cut
})
it('lays pieces end to end and locates Scene time inside the source', () => {
  const l = sceneLayout([{ file: 'a.html', to: 2, total: 6 }, { file: 'a.html', from: 4, total: 6 }], 30)
  expect(l.duration).toBe(4)
  expect(l.locate(2.5)).toEqual({ scene: 1, file: 'a.html', sceneTime: 4.5 })
  expect(l.rows()[1]).toMatchObject({ start: 2, end: 4, len: 2, first: 120 })
})
it('a piece past a shortened Scene holds 1 s with an error; the others keep their length', () => {
  const l = sceneLayout([{ file: 'a.html', total: 1 }, { file: 'a.html', from: 4, total: 1 }], 30)
  expect(l.rows()[1]).toMatchObject({ len: 1, error: expect.stringMatching(/starts at 4s/) })
})

// draw-each-frame.test.ts
it('draws a piece from its first Frame', async () => {
  const times: number[] = []
  const video: number[] = []
  await drawEachFrame({ fps: 30, signal: new AbortController().signal, onProgress: () => {},
    scenes: [{ first: 120, total: 2 / 30, renderAt: (t: number) => void times.push(t) }],
    add: async (_s, t) => void video.push(t) })
  expect(times).toEqual([4, 121 / 30])
  expect(video).toEqual([0, 1 / 30])
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer` → FAIL.
- [ ] **Step 3: Implement.**
  - `pieceFrames`: `first = frameCount(from ?? 0, fps)`, `end = min(frameCount(to ?? total, fps), frameCount(total, fps))`. If the piece has `from` or `to` and `end <= first`: error `` `starts at ${from ?? 0}s, but the Scene is only ${total}s long` `` when `first >= frameCount(total)`, else `'is shorter than one Frame'`.
  - A piece error holds `BROKEN_LENGTH`, like a broken Scene.
  - `locate`: `sceneTime = first / fps + offset`.
  - `drawEachFrame`: `renderAt(((scene.first ?? 0) + f) / fps)`.
- [ ] **Step 4: Run** → PASS.
- [ ] **Step 5: Write `pieces.e2e.ts` (failing first).** One 100x100 Scene, `TOTAL = 3`, red in second 0, green in 1, blue in 2. `scenes: [{file, to: 1}, {file, from: 2}]`. Assert: the Scene list has 2 rows reading `1.00s`; the preview at Project time 1.5 is blue (`scene-pixel.ts`); an Export (`answerSave`) has 60 frames by `ffprobe`; pixels at 0.5 s and 1.5 s are red and blue (`pixelAt` as in `export.e2e.ts`); the Scene file's bytes are unchanged.
- [ ] **Step 6: Wire `main.ts`.** `slots` stay keyed by file, one page per file: `sync()` uses the unique `project.scenes.map(p => p.file)`; `retime()` passes `{ ...piece, total, error }`; the Scene list has one row per piece sharing the slot's thumbnail; Export gives `drawable(frame, len)` plus `first` per row; `openForExport` opens each unique file once and maps pieces to those pages; `files-ui` gets `scenes: () => project.scenes.map(p => p.file)`. A row with an error blocks Export with that message.
- [ ] **Step 7:** `npm run typecheck && npm test && npm run e2e` → PASS. Commit: `feat: play and export Scene pieces`

---

### Task 3: Notes follow pieces

**Files:** Modify `viewer/scene-layout.ts`, `viewer/scene-layout.test.ts`, `notes/notes.ts` only if `sceneIndex` needs it. Check callers in `notes-ui.ts` by search.

**Interfaces:**
- Consumes: Task 2's layout.
- Produces: unchanged signatures `noteTime(note): number` (NaN when not playing) and `flag(note, span?): string`, with new values `'cut from video'` and `'partly cut'`. `scenesIn(r)` lists each run of neighbouring pieces of one file once.

- [ ] **Step 1: Write the failing tests**

```ts
const cut = sceneLayout([{ file: 'a.html', to: 2, total: 6 }, { file: 'a.html', from: 4, total: 6 }, { file: 'b.html', total: 2 }], 30)
it('a Note moves to the piece that holds its time', () => {
  expect(cut.noteTime({ scene: 'a.html', sceneTime: 5 })).toBeCloseTo(3)
  expect(cut.flag({ scene: 'a.html', sceneTime: 5 })).toBe('')
})
it('a Note on a removed part is cut from video, and has no time', () => {
  expect(cut.noteTime({ scene: 'a.html', sceneTime: 3 })).toBeNaN()
  expect(cut.flag({ scene: 'a.html', sceneTime: 3 })).toBe('cut from video')
  expect(cut.flag({ scene: 'a.html', sceneTime: 7 })).toBe('past its Scene end')
})
it('splitting a Scene does not break a span over a cut between Scenes', () => {
  const split = sceneLayout([{ file: 'a.html', to: 1, total: 2 }, { file: 'a.html', from: 1, total: 2 }, { file: 'b.html', total: 2 }], 30)
  const note = { scene: 'a.html', scenes: ['a.html', 'b.html'], sceneTime: 1.5 }
  expect(split.noteTime(note)).toBeCloseTo(1.5)
  expect(split.flag(note, { start: 1.5, end: 2.5 })).toBe('')
  expect(split.scenesIn({ start: 0.5, end: 2.5 })).toEqual(['a.html', 'b.html'])
})
it('a span that lost part of its content is partly cut', () => {
  expect(cut.flag({ scene: 'a.html', sceneTime: 1.5 }, { start: 1.5, end: 2.5 })).toBe('partly cut')
})
it('an older span on a Scene listed twice still resolves', () => {
  const twice = sceneLayout([{ file: 'a.html', total: 1 }, { file: 'a.html', total: 1 }], 30)
  expect(twice.flag({ scene: 'a.html', scenes: ['a.html', 'a.html'], sceneTime: 0.5 }, { start: 0.5, end: 1.5 })).toBe('')
})
```
Add one more: deleting the piece and then restoring the full list gives the original `noteTime` again.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
  - Find the Scene run: try the raw piece order with `sceneIndex`; if `crossedApart`, try the order with neighbouring equal files collapsed. Then pick the first piece in that run (for a Note without `scenes`: the first piece of the file anywhere) whose Frames hold `sceneTime`.
  - Flag order: gone → Scenes around this span changed → past its Scene end (`sceneTime` Frame ≥ the Scene's Frames) → cut from video → past the Project end → partly cut.
  - Partly cut: walk Frames from the start for the span's length. A step to the next piece is unbroken when it is the same file and starts where the last ended, or a different file where the last piece reached its Scene's end and the next starts at Frame 0.
- [ ] **Step 4: Run** `npx vitest run src/renderer && npx electron-vite build && npx playwright test src/e2e/notes.e2e.ts` → PASS. Check a cut-from-video Note has a list row, no marker and no pin.
- [ ] **Step 5:** Commit: `feat: Notes follow Scene pieces`

---

### Task 4: Sound pieces play and export

**Files:** Modify `viewer/audio.ts`, `viewer/audio.test.ts`, `main/mix.ts`, `main/mix.test.ts`, `main.ts` (`loadAudio`), `timeline/timeline-ui.ts` (waveform and width).

**Interfaces:**
- Consumes: `Audio.from`, `Audio.to`.
- Produces: `soundSpan(a: Audio, duration: number): { from: number; len: number }` in `audio.ts`. `AudioInput` gains `from?: number; to?: number`. `applyLanes(list: Audio[], decoded: Map<string, Lane>): Lane[]`, which takes only `buffer` and `error` from the decoded lane.

- [ ] **Step 1: Write the failing tests.** Change the fake `start` in `audio.test.ts` to record all arguments.

```ts
it('plays only the kept part of a sound', () => {
  const { ctx, sources } = fakeContext()
  const audio = createAudio(ctx as unknown as AudioContext)
  audio.setLanes([{ ...lane(5, 20), from: 8, to: 11 }])
  audio.play(6)
  expect(sources[0].started).toEqual([10, 9, 2]) // 1 s into the piece: source second 9, 2 s left
  audio.play(8)
  expect(sources).toHaveLength(1) // the piece has ended
})
it('a lane never keeps a from or to that project.json no longer has', () => {
  const buffer = { duration: 4 } as AudioBuffer
  const old = new Map([['a.wav', { file: 'a.wav', start: 0, volume: 1, from: 1, to: 2, buffer }]])
  expect(applyLanes([{ file: 'a.wav', start: 0, volume: 1 }], old)).toEqual([{ file: 'a.wav', start: 0, volume: 1, buffer }])
})
// mix.test.ts (real ffmpeg): long.wav is 10 s, the video 3 s
it('mixes only from..to, placed at start', () => {
  const out = mixInto('cut.mp4', [{ file: 'long.wav', start: 1, volume: 1, from: 4, to: 5 }])
  expect(peak(out, 0.1, 0.9)).toBeLessThan(-60)
  expect(peak(out, 1.2, 1.8)).toBeGreaterThan(-30)
  expect(peak(out, 2.2, 2.9)).toBeLessThan(-60)
})
```
Also: `audioInputs` rejects a non-number or negative `from`, and `to <= from` (these go into an ffmpeg filter string).

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Player: `src.start(when, from + skip, len - skip)`. Mix: after `pan` and `aresample`, add `atrim=start=F[:end=T],asetpts=PTS-STARTPTS` before `volume` and `adelay`, only when `from` or `to` is set. Timeline block width is `len`; draw only that slice of the waveform with the SVG `viewBox`.
- [ ] **Step 4: Run** `npm test && npx electron-vite build && npx playwright test src/e2e/audio.e2e.ts src/e2e/export.e2e.ts` → PASS.
- [ ] **Step 5:** Commit: `feat: play and export sound pieces`

---

### Task 5: Safe saving

**Files:** Modify `main/project-files.ts`, `main/project-files.test.ts`, `main/index.ts` (`handleProjectFiles`), `preload/index.ts`, `renderer/bridge.ts`, `main.ts` (`saveAudio`). Create `docs/adr/0008-app-writes-timeline.md`.

**Interfaces:**
- Produces: `type Timeline = { scenes: ScenePiece[]; audio: Audio[] }`; `writeTimeline(dir: string, base: unknown, next: unknown): Promise<boolean>` (true: the file changed elsewhere, read it again), replacing `writeAudio`. IPC `project:timeline`; bridge `project.setTimeline(base: Timeline, next: Timeline): Promise<boolean>`. Conflict error text: `project.json changed outside NexClip. It was reloaded; make the edit again`.

- [ ] **Step 1: Write the failing tests.** Port every `writeAudio` test to `writeTimeline`, then add:

```ts
const base = { scenes: [{ file: 'a.html' }], audio: [] }
it('writes pieces, whole Scenes as names, and keeps other keys', async () => {
  const dir = project()
  await writeTimeline(dir, base, { scenes: [{ file: 'a.html', to: 1 }, { file: 'a.html' }], audio: [] })
  expect(read(dir)).toEqual({ ...PROJECT, scenes: [{ file: 'a.html', to: 1 }, 'a.html'], audio: [] })
})
it("refuses an edit made over an outside change, and leaves Claude's file as it is", async () => {
  const dir = project()
  const theirs = JSON.stringify({ ...PROJECT, scenes: ['a.html', 'b.html'] })
  writeFileSync(join(dir, 'project.json'), theirs)
  await expect(writeTimeline(dir, base, { scenes: [{ file: 'a.html', to: 1 }], audio: [] })).rejects.toThrow('changed outside NexClip')
  expect(readFileSync(join(dir, 'project.json'), 'utf8')).toBe(theirs)
})
it('accepts an outside change to other keys, and says to re-read', async () => {
  const dir = project({ ...PROJECT, name: 'Renamed' })
  expect(await writeTimeline(dir, base, base)).toBe(true)
  expect(read(dir).name).toBe('Renamed')
})
it('two quick edits both land, the second built on the first', async () => {
  const dir = project()
  const one = { scenes: [{ file: 'a.html', to: 2 }], audio: [] }
  const two = { scenes: [{ file: 'a.html', to: 1 }], audio: [] }
  await Promise.all([writeTimeline(dir, base, one), writeTimeline(dir, one, two)])
  expect(read(dir).scenes).toEqual([{ file: 'a.html', to: 1 }])
})
```
Also: a Scene piece that leads outside the Project through a link is refused, as audio is.

- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** Compare `parseProject(disk)`'s `scenes` and `audio` with those of `parseProject({ ...disk, ...base })`, so key order and short forms don't matter. Keep the serial queue, `staysUnder`, size cap, `writeOwned`. In `main.ts`, replace `saveAudio` with `saveTimeline(next: Timeline)` that passes the current lists as `base`.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run e2e` → PASS.
- [ ] **Step 5:** Write ADR 0008: the app now writes `scenes` and `audio`; the base check; the remaining check-to-rename gap. Commit: `feat: save Timeline edits without overwriting outside changes`

---

### Task 6: Edit and history rules

**Files:** Create `timeline/edits.ts`, `timeline/edits.test.ts`, `timeline/history.ts`, `timeline/history.test.ts`.

**Interfaces:**
- Consumes: `ScenePiece`, `Audio`, `pieceFrames`, `soundSpan`.
- Produces (all pure; `null` means "not allowed"; times in the results are whole Frames; a value equal to the source's beginning or end is left out):
  - `splitScene(scenes: ScenePiece[], i: number, offset: number, total: number, fps: number): ScenePiece[] | null` (`offset`: Frames into the piece)
  - `deleteScene(scenes, i): ScenePiece[] | null`
  - `trimScene(scenes, i, edge: 'from' | 'to', frame: number, total, fps): ScenePiece[]` (`frame`: source Frame)
  - `moveScene(scenes, i, to: number): ScenePiece[]` (`to`: its index afterwards)
  - `splitAudio(audio: Audio[], i, time: number, duration: number, fps): Audio[] | null` (`time`: Project time)
  - `trimAudio(audio, i, edge, time: number, duration, fps): Audio[]`
  - `deleteAudio(audio, i): Audio[]`
  - `audioRows(items: { file: string; start: number; len: number }[]): number[][]`
  - `createHistory<T>(): { push(before: T): void; undo(now: T): T | null; redo(now: T): T | null; clear(): void; readonly canUndo: boolean; readonly canRedo: boolean }`

- [ ] **Step 1: Write the failing tests**

```ts
const a = { file: 'a.html' }
const m = { file: 'm.wav', start: 1, volume: 0.5 }
it('splits at a Frame, and not on the first Frame', () => {
  expect(splitScene([a], 0, 60, 6, 30)).toEqual([{ file: 'a.html', to: 2 }, { file: 'a.html', from: 2 }])
  expect(splitScene([a], 0, 0, 6, 30)).toBeNull()
  expect(splitScene([a], 0, 180, 6, 30)).toBeNull()
})
it('keeps at least one Scene piece', () => expect(deleteScene([a], 0)).toBeNull())
it('trims inside the source, at least one Frame, and drops a restored end', () => {
  expect(trimScene([a], 0, 'to', 60, 6, 30)).toEqual([{ file: 'a.html', to: 2 }])
  expect(trimScene([{ file: 'a.html', to: 2 }], 0, 'to', 999, 6, 30)).toEqual([a])
  expect(trimScene([{ file: 'a.html', to: 2 }], 0, 'from', 999, 6, 30)).toEqual([{ file: 'a.html', from: 59 / 30, to: 2 }])
})
it('moves a piece', () => expect(moveScene([a, { file: 'b.html' }], 1, 0)).toEqual([{ file: 'b.html' }, a]))
it('splits a sound without moving what is heard', () => {
  expect(splitAudio([m], 0, 3, 10, 30)).toEqual([{ ...m, to: 2 }, { ...m, start: 3, from: 2 }])
  expect(splitAudio([m], 0, 1, 10, 30)).toBeNull()
  expect(splitAudio([m], 0, 11, 10, 30)).toBeNull()
})
it('a left trim moves start with it, and stops at Project time 0', () => {
  expect(trimAudio([m], 0, 'from', 3, 10, 30)).toEqual([{ ...m, start: 3, from: 2 }])
  expect(trimAudio([{ ...m, from: 5 }], 0, 'from', -9, 10, 30)).toEqual([{ ...m, start: 0, from: 4 }])
})
it('pieces of one file share a row unless they overlap', () => {
  expect(audioRows([{ file: 'm', start: 0, len: 2 }, { file: 'x', start: 5, len: 1 }, { file: 'm', start: 2, len: 2 }, { file: 'm', start: 1, len: 2 }])).toEqual([[0, 2], [1], [3]])
})
it('undo and redo walk the edits; a new edit drops redo; clear forgets all', () => {
  const h = createHistory<number>()
  h.push(1); h.push(2)
  expect(h.undo(3)).toBe(2)
  expect(h.redo(2)).toBe(3)
  expect(h.undo(3)).toBe(2)
  h.push(2)
  expect(h.canRedo).toBe(false)
  h.clear()
  expect([h.canUndo, h.undo(9)]).toEqual([false, null])
})
```

- [ ] **Step 2: Run** `npx vitest run src/renderer/timeline` → FAIL.
- [ ] **Step 3: Implement.** Row order follows each row's first entry. Pieces that only touch don't overlap.
- [ ] **Step 4: Run** → PASS. Commit: `feat: Timeline edit and undo rules`

---

### Task 7: Select, toolbar and shortcuts

**Files:** Modify `index.html` (Timeline title bar), `styles/app.css`, `timeline/timeline-ui.ts`, `main.ts`, `icons.ts`, `LICENSE`. Create `src/e2e/editing.e2e.ts`.

**Interfaces:**
- Consumes: Tasks 5 and 6.
- Produces: `type Selection = { kind: 'scene' | 'audio'; index: number } | null`. The Timeline takes `{ state(): Timeline; edit(next: Timeline): void; undo(): void; redo(): void; can(): { edit: boolean; undo: boolean; redo: boolean } }` in place of today's `{ list, edit }`. Buttons `#undo`, `#redo`, `#cut`, `#delete`. A selected block has `aria-selected="true"`.

- [ ] **Step 1: Write `editing.e2e.ts` (failing).** Project from `pieces.e2e.ts` (one 3 s three-colour Scene) plus a 3 s `tone.wav`. Tests:
  - Initially all four buttons are disabled. Click the Scene piece → Delete disabled (only piece). Seek to 1 s → Cut enabled; click it → 2 pieces in `project.json`. Cut at 2 s with the **S** key → 3. Select the middle, press **Delete** → `[{file,to:1},{file,from:2}]`, duration 2 s.
  - **Ctrl+Z** (use the Mac-safe key helper, see `mac-keys.test.ts`) twice → the file shows 1 piece, then 2 as each lands; **Ctrl+Y** redoes. The `#undo` and `#redo` buttons do the same.
  - Fast: press Delete, Ctrl+Z, Ctrl+Z with no waits → no error message, and `project.json` ends matching the screen.
  - Sound: cut the tone at 1 s → 2 entries, still **one** row. Delete a piece with the Delete button.
  - Note mode: type in the Note box, press Ctrl+Z → `project.json` unchanged. Pressing S there types "s".
  - Outside change: rewrite `scenes` in `project.json` → Undo becomes disabled and the new list shows.
  - During an Export and with broken JSON: all four disabled.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.**
  - Clicking a block selects it and seeks to the pointer. Clicking empty space or Escape clears the selection.
  - After every edit: update `project`, `retime`, `sync`, then `tr.reload` over only the new slots, so the Scene list, Notes and Timeline redraw; then save through `saveTimeline`. Push the previous `Timeline` to history for edits only, including sound added from Files or moved.
  - In `applySaves`, when a re-read `scenes` or `audio` differs from what the page holds and it was not the app's own write: `history.clear()` and clear the selection. A refused save does the same and shows the conflict message.
  - Delete the per-sound remove button; keep arrow-key nudging. On a Mac, Backspace also deletes.
  - Ignore shortcuts when the target is a text field or textarea, and while a dialog is open.
  - Rows come from `audioRows`.
  - Icons: Undo uses `arrow-undo`; Redo mirrors it in CSS. Delete uses `delete`. Cut needs scissors: copy Lucide's `scissors` into `icons.ts`.
  - Tooltips show the action and shortcut. `layout.e2e.ts` must still pass: below 1000 px of Timeline width, buttons show icons only.
- [ ] **Step 4: Run** `npm run typecheck && npm test && npm run e2e`. Update `audio.e2e.ts` and `files.e2e.ts` where they use the removed remove button or one row per entry. → PASS.
- [ ] **Step 5:** Commit: `feat: cut, delete and undo on the Timeline`

---

### Task 8: Drag to move and trim

**Files:** Modify `timeline/timeline-ui.ts`, `styles/app.css`, `e2e/editing.e2e.ts`.

**Interfaces:** Consumes `moveScene`, `trimScene`, `trimAudio`, `Selection`.

- [ ] **Step 1: Add failing tests.**
  - Drag the second Scene piece before the first → order swaps in `project.json`.
  - Drag a piece's right edge left by 1 s of pixels → `to` shrinks by 1 s (±1 Frame); drag it far right → `to` is gone.
  - Sound: drag the left edge right → `start` and `from` grow equally; drag its body → only `start` changes.
  - Dragging on the ruler moves the playhead and changes nothing in the file.
  - With Note mode on, dragging across a Scene piece makes a span Note and moves nothing.
  - A broken Scene's piece can be moved but its edges do nothing.
  - One drag is one undo step.
- [ ] **Step 2: Run** → FAIL.
- [ ] **Step 3: Implement.** On a block, `pointerdown` stops the track's scrub unless Note mode picks spans. Under 4 px is a click. The edge zone is 8 px, or a third of a narrow block. Preview during the drag, write once on release, and keep the existing held-lane and spring behaviour for sound moves (`lanesHeld` must cover Scene drags too, so a save mid-drag doesn't replace the held block).
- [ ] **Step 4: Run** `npm run e2e`. In `timeline-motion.e2e.ts`, `multi-scene.e2e.ts` and `notes.e2e.ts`, tests that scrub by dragging at the strips' height must drag on the ruler instead; their other assertions stay. → PASS.
- [ ] **Step 5:** Add toolbar, selected, trimming and cut-from-video states to `scripts/shot-states.mjs`; run `npm run shot:states -- .scratch/shots`; open every PNG.
- [ ] **Step 6:** Commit: `feat: drag to move and trim Timeline pieces`

---

### Task 9: Teach Claude and update the docs

**Files:** Modify `skills/nexclip/SKILL.md`, `skills/nexclip/fix-notes.md`, `GLOSSARY.md`, `README.md`.

- [ ] **Step 1: `SKILL.md`:** document both piece forms under `project.json`; add: keep the user's pieces, order and sound edits unless asked; when a fix moves timing inside a cut Scene, check what each piece now shows and tell the user; don't change `from` or `to` without asking.
- [ ] **Step 2: `fix-notes.md`:** how to find where a Note or span plays across pieces; leave a "cut from video" Note open and say so; replace the "Scene k runs from the sum of the earlier Scenes' lengths" rule with the piece-length rule.
- [ ] **Step 3:** `GLOSSARY.md`: add **Piece**; update Scene list, Timeline, Audio file and Note-related entries. `README.md`: a short editing section with the shortcuts.
- [ ] **Step 4:** Run `npm test && npx electron-vite build && npx playwright test src/e2e/skill-final-check.e2e.ts src/e2e/setup.e2e.ts` → PASS.
- [ ] **Step 5:** Commit: `docs: pieces for Claude and users`
- [ ] **Step 6:** Tell the owner to click **Update skill** in the Setup window, then try a real cut with `npm run dev` and export it.
