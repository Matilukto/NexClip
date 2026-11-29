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
  if (total === undefined) return { len: error ? BROKEN_LENGTH : 0, first: 0, error }
  const frames = pieceFrames({ file, from, to }, total, fps)
  if (frames.error) return { len: BROKEN_LENGTH, first: frames.first, error: error ?? `${file}: ${frames.error}` }
  // A whole Scene keeps the length it reports, as before pieces.
  const cut = from !== undefined || to !== undefined
  return { len: cut ? frames.count / fps : total, first: frames.first, error }
}

/** Where each Scene piece sits in Project time, given the lengths the Scenes report (project.json order). */
export function sceneLayout(reported: SceneState[], fps: number) {
  const scenes = reported.map(({ file, from, to, total, error }) => ({ file, from, to, total, error })) // a copy: the layout never changes under its reader
  const shown = scenes.map((s) => measure(s, fps))
  const lens = shown.map((s) => s.len)
  const pt = projectTime(lens, fps)
  const order = scenes.map((s) => s.file)
  const settled = scenes.every((s) => s.total !== undefined || !!s.error)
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
    rows: () => scenes.map(({ file, from, to }, i) => ({ file, from, to, start: pt.sceneStart(i), end: pt.sceneEnd(i), ...shown[i] })),
    /**
     * The Scenes Project time span r covers, in order. Only Scenes with Frames: one with none (loading, TOTAL 0) was
     * never on screen, so its leaving splits nothing.
     */
    scenesIn: (r: Range) =>
      order
        .map((file, i) => [file, i] as const)
        .slice(pt.locate(r.start).scene, pt.locate(r.end - 1 / fps).scene + 1)
        .filter(([, i]) => pt.sceneEnd(i) > pt.sceneStart(i))
        .map(([file]) => file),
    /** A Note's Project time in today's Scene order (a span's start); NaN when its Scene is no longer in the Project. */
    noteTime: (note: Pick<Note, 'scene' | 'scenes' | 'sceneTime'>) => timeIn(sceneIndex(note, order), note.sceneTime, pt),
    /**
     * Why the Note cannot be fixed where it points ('' when it can): its Scene is gone, it is now past its Scene's end, or
     * (a span, `span` being where it is today) the Scenes it crossed are no longer neighbours or it runs past the Project end.
     */
    flag(note: Pick<Note, 'scene' | 'scenes' | 'sceneTime'>, span?: Range) {
      const i = sceneIndex(note, order)
      if (i < 0) return 'Scene not in the Project'
      if (crossedApart(note, order)) return 'Scenes around this span changed'
      // Only a Scene that opened has a length to be past; a broken or still loading one flags nothing.
      const opened = !scenes[i].error && scenes[i].total !== undefined
      if (opened && pt.frameAt(pt.sceneStart(i) + note.sceneTime) >= pt.frameAt(pt.sceneEnd(i))) return 'past its Scene end'
      if (!span) return ''
      // A span is past the end once it runs beyond the last Frame. Only judged once settled, so a Project still loading
      // never flags one.
      return settled && pt.frameAt(span.end) > pt.frames ? 'past the Project end' : ''
    },
  }
}

export type SceneLayout = ReturnType<typeof sceneLayout>
