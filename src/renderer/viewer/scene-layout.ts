import { crossedApart, sceneIndex, type Note, type Range } from '../notes/notes'
import type { ScenePiece } from './project'
import { frameCount, projectTime, timeIn } from './project-time'

// A broken Scene keeps its last good length, so later Scenes do not move. shortcut: one that never opened holds 1 s so its
// error shows in place; revisit if the Timeline needs to mark that length as unknown.
export const BROKEN_LENGTH = 1

/** A Scene piece as the viewer knows it: its whole Scene's length once it opened (`total`), or why it failed. */
export type SceneState = ScenePiece & { total?: number; error?: string }

/**
 * The Frames a piece keeps of its Scene, `total` seconds long: its first source Frame and how many. One rule for from and
 * to (the first Frame at or after the time), so pieces that meet never repeat or skip a Frame. A to past the end stops at
 * the end; a cut piece that keeps no Frame says why.
 */
export function pieceFrames({ from, to }: ScenePiece, total: number, fps: number): { first: number; count: number; error?: string } {
  const first = frameCount(from ?? 0, fps)
  const whole = frameCount(total, fps)
  const count = Math.max(0, Math.min(frameCount(to ?? total, fps), whole) - first)
  if (count || (from === undefined && to === undefined)) return { first, count }
  return { first, count, error: first >= whole ? `starts at ${from ?? 0}s, but the Scene is only ${total}s long` : 'is shorter than one Frame' }
}

// What one piece shows: its length in seconds and its first source Frame, or why it cannot play.
function measure({ file, from, to, total, error }: SceneState, fps: number) {
  if (total === undefined) return { len: error ? BROKEN_LENGTH : 0, first: 0, error, cutError: false }
  const frames = pieceFrames({ file, from, to }, total, fps)
  if (frames.error) return { len: BROKEN_LENGTH, first: frames.first, error: error ?? `${file}: ${frames.error}`, cutError: true }
  // A whole Scene keeps the length it reports, as before pieces.
  const cut = from !== undefined || to !== undefined
  return { len: cut ? frames.count / fps : total, first: frames.first, error, cutError: false }
}

/** Where each Scene piece sits in Project time, given the lengths the Scenes report (project.json order). */
export function sceneLayout(reported: SceneState[], fps: number) {
  const scenes = reported.map(({ file, from, to, total, error }) => ({ file, from, to, total, error })) // a copy: the layout never changes under its reader
  const shown = scenes.map((s) => measure(s, fps))
  const lens = shown.map((s) => s.len)
  const pt = projectTime(lens, fps)
  const order = scenes.map((s) => s.file)
  const settled = scenes.every((s) => s.total !== undefined || !!s.error)
  const count = (i: number) => pt.frameAt(pt.sceneEnd(i)) - pt.frameAt(pt.sceneStart(i))
  // A Scene that opened has a known length; a broken or still loading one does not, so nothing is judged against it.
  const opened = (i: number) => !scenes[i].error && scenes[i].total !== undefined

  // Neighbouring pieces of one file count as one Scene: splitting a Scene changes no neighbours.
  const groups: number[][] = []
  order.forEach((file, i) => (i && order[i - 1] === file ? groups.at(-1)!.push(i) : groups.push([i])))
  const joined = groups.map((g) => order[g[0]])

  /**
   * The pieces a Note's Scene may be in, and whether the Scenes a span crossed are apart. A span over a cut takes the run
   * its crossed Scenes still follow, as listed or with split pieces joined; any other Note takes every piece of its file.
   */
  function find(note: Pick<Note, 'scene' | 'scenes' | 'sceneTime'>) {
    const all = order.flatMap((file, i) => (file === note.scene ? [i] : []))
    if (!note.scenes) return { pieces: all, apart: false }
    if (!crossedApart(note, order)) {
      const at = sceneIndex(note, order)
      return { pieces: groups.find((g) => g.includes(at))!, apart: false }
    }
    if (!crossedApart(note, joined)) return { pieces: groups[sceneIndex(note, joined)], apart: false }
    return { pieces: all, apart: all.length > 0 }
  }

  /**
   * The piece a Note's Scene time is in now: the first of `pieces` that holds its Frame. With none: past the Scene's end it
   * waits at the last piece; a Frame the Scene still has was cut from the video (cut: true, no piece).
   */
  function holder(pieces: number[], sceneTime: number) {
    const frame = pt.frameAt(sceneTime)
    // A Scene whose length is unknown can hold any time: its placeholder keeps its Notes.
    const held = pieces.find((i) => scenes[i].total === undefined || (!shown[i].cutError && frame >= shown[i].first && frame < shown[i].first + count(i)))
    if (held !== undefined) return { i: held, past: false, cut: false }
    const last = pieces.at(-1)
    const past = last !== undefined && scenes[last].total !== undefined && frame >= frameCount(scenes[last].total!, fps)
    return past ? { i: last, past, cut: false } : { i: undefined, past, cut: true }
  }

  // Whether the n Frames from Project Frame `from` still play as they did: each step to another piece either carries on in
  // the same Scene, or leaves a Scene at its end for the start of the next.
  function unbroken(from: number, n: number) {
    const playing = order.flatMap((_, i) => (count(i) > 0 ? [i] : []))
    return playing.slice(1).every((q, k) => {
      const p = playing[k]
      const start = pt.frameAt(pt.sceneStart(q))
      if (start <= from || start >= from + n) return true // the span does not cross this cut
      if (!opened(p) || !opened(q)) return true
      const end = shown[p].first + count(p)
      if (order[p] === order[q] && shown[q].first === end) return true
      return end === frameCount(scenes[p].total!, fps) && shown[q].first === 0
    })
  }

  return {
    duration: pt.duration,
    frames: pt.frames,
    frameAt: pt.frameAt,
    sceneStart: pt.sceneStart,
    sceneEnd: pt.sceneEnd,
    /** Every Scene opened or failed. */
    settled,
    /** The Scene showing at Project time t (clamped to the video), and the Scene time in it. */
    locate(t: number) {
      const { scene, sceneTime } = pt.locate(t)
      return { scene, file: order[scene], sceneTime: (shown[scene]?.first ?? 0) / fps + sceneTime }
    },
    /** One row per Scene piece, in order: where it sits, the length it holds and its first source Frame. */
    rows: () => scenes.map(({ file, from, to }, i) => {
      const { len, first, error } = shown[i]
      return { file, from, to, start: pt.sceneStart(i), end: pt.sceneEnd(i), len, first, error }
    }),
    /**
     * The Scenes Project time span r covers, in order, each run of neighbouring pieces of one Scene once. Only pieces with
     * Frames: one with none (loading, TOTAL 0) was never on screen, so its leaving splits nothing.
     */
    scenesIn: (r: Range) =>
      order
        .map((file, i) => [file, i] as const)
        .slice(pt.locate(r.start).scene, pt.locate(r.end - 1 / fps).scene + 1)
        .filter(([, i]) => pt.sceneEnd(i) > pt.sceneStart(i))
        .map(([file]) => file)
        .filter((file, k, list) => file !== list[k - 1]),
    /** A Note's Project time in today's pieces (a span's start); NaN when its Scene, or its part of it, is not playing. */
    noteTime(note: Pick<Note, 'scene' | 'scenes' | 'sceneTime'>) {
      const { i } = holder(find(note).pieces, note.sceneTime)
      return i === undefined ? NaN : timeIn(i, Math.max(0, note.sceneTime - shown[i].first / fps), pt)
    },
    /**
     * Why the Note cannot be fixed where it points ('' when it can): its Scene is gone, it is now past its Scene's end or on
     * a part cut from the video, or (a span, `span` being where it is today) the Scenes it crossed are no longer
     * neighbours, it runs past the Project end or part of what it covered is cut.
     */
    flag(note: Pick<Note, 'scene' | 'scenes' | 'sceneTime'>, span?: Range) {
      if (!order.includes(note.scene)) return 'Scene not in the Project'
      const { pieces, apart } = find(note)
      if (apart) return 'Scenes around this span changed'
      const { i, past, cut } = holder(pieces, note.sceneTime)
      if (past && opened(i!)) return 'past its Scene end'
      if (cut) return pieces.some(opened) ? 'cut from video' : ''
      if (!span) return ''
      // A span is past the end once it runs beyond the last Frame. Only judged once settled, so a Project still loading
      // never flags one.
      if (!settled) return ''
      if (pt.frameAt(span.end) > pt.frames) return 'past the Project end'
      return unbroken(pt.frameAt(span.start), pt.frameAt(span.end) - pt.frameAt(span.start)) ? '' : 'partly cut'
    },
  }
}

export type SceneLayout = ReturnType<typeof sceneLayout>
