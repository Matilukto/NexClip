/**
 * The Timeline's edits, all pure: each takes a list and gives a new one, or null when the edit is not allowed. The times
 * they write are whole Frames, and a from or to at its source's beginning or end is left out.
 */
import { soundSpan } from '../viewer/audio'
import type { Audio, ScenePiece } from '../viewer/project'
import { frameAt, frameCount } from '../viewer/project-time'
import { pieceFrames } from '../viewer/scene-layout'

export type Edge = 'from' | 'to'

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)
const replace = <T>(list: T[], i: number, ...items: T[]) => [...list.slice(0, i), ...items, ...list.slice(i + 1)]
const without = <T>(list: T[], i: number) => replace(list, i)

// The piece of `file` over source Frames first to end (end not included), in a Scene of `whole` Frames.
const scenePiece = (file: string, first: number, end: number, whole: number, fps: number): ScenePiece => ({
  file,
  ...(first > 0 && { from: first / fps }),
  ...(end < whole && { to: end / fps }),
})

/** Cuts piece i in two, `offset` Frames into it: that Frame starts the second piece. */
export function splitScene(scenes: ScenePiece[], i: number, offset: number, total: number, fps: number): ScenePiece[] | null {
  const { first, count, error } = pieceFrames(scenes[i], total, fps)
  if (error || offset <= 0 || offset >= count) return null
  const { file } = scenes[i]
  const whole = frameCount(total, fps)
  return replace(scenes, i, scenePiece(file, first, first + offset, whole, fps), scenePiece(file, first + offset, first + count, whole, fps))
}

/** Takes piece i out of the video. The last piece stays: a Project needs a Scene. */
export const deleteScene = (scenes: ScenePiece[], i: number) => (scenes.length > 1 ? without(scenes, i) : null)

/** Moves one edge of piece i to source Frame `frame` (for `to`, the first Frame not kept), inside the Scene, keeping a Frame. */
export function trimScene(scenes: ScenePiece[], i: number, edge: Edge, frame: number, total: number, fps: number): ScenePiece[] {
  const { first, count, error } = pieceFrames(scenes[i], total, fps)
  if (error) return scenes
  const whole = frameCount(total, fps)
  const end = first + count
  const next = edge === 'from' ? [clamp(frame, 0, end - 1), end] : [first, clamp(frame, first + 1, whole)]
  return replace(scenes, i, scenePiece(scenes[i].file, next[0], next[1], whole, fps))
}

/** Moves piece i so that it is at index `to` afterwards. */
export function moveScene(scenes: ScenePiece[], i: number, to: number) {
  const rest = without(scenes, i)
  return [...rest.slice(0, to), scenes[i], ...rest.slice(to)]
}

// A time on its nearest Frame.
const snap = (t: number, fps: number) => frameAt(t + 0.5 / fps, fps) / fps
const EPS = 1e-6

// Sound `a` playing source seconds from..to of its file, `duration` s long, at Project time `start`.
const soundPiece = ({ file, volume }: Audio, start: number, from: number, to: number, duration: number): Audio => ({
  file,
  start,
  volume,
  ...(from > EPS && { from }),
  ...(to < duration - EPS && { to }),
})

/** Cuts sound i in two at Project time `time`. Both parts are heard exactly when they were. */
export function splitAudio(audio: Audio[], i: number, time: number, duration: number, fps: number): Audio[] | null {
  const a = audio[i]
  const { from, len } = soundSpan(a, duration)
  const at = snap(from + time - a.start, fps) // inside the file, on a Frame
  if (at - from < 1 / fps - EPS || from + len - at < 1 / fps - EPS) return null
  return replace(audio, i, soundPiece(a, a.start, from, at, duration), soundPiece(a, a.start + at - from, at, from + len, duration))
}

/**
 * Moves one edge of sound i to Project time `time`, inside its file, keeping a Frame. The left edge takes start with it,
 * so what remains plays when it did, and stops at Project time 0.
 */
export function trimAudio(audio: Audio[], i: number, edge: Edge, time: number, duration: number, fps: number): Audio[] {
  const a = audio[i]
  const { from, len } = soundSpan(a, duration)
  if (!len) return audio
  const end = from + len
  const at = snap(from + time - a.start, fps) // the edge's place inside the file
  if (edge === 'to') return replace(audio, i, soundPiece(a, a.start, from, clamp(at, from + 1 / fps, duration), duration))
  const next = clamp(at, Math.max(0, from - a.start), end - 1 / fps)
  return replace(audio, i, soundPiece(a, Math.max(0, a.start + next - from), next, end, duration))
}

export const deleteAudio = (audio: Audio[], i: number) => without(audio, i)

/**
 * The Timeline's sound rows, as indexes into `items`: pieces of one file share a row while they do not overlap (pieces
 * that only touch do not). Rows are in the order of their first piece.
 */
export function audioRows(items: { file: string; start: number; len: number }[]) {
  const rows: number[][] = []
  items.forEach((a, i) => {
    const row = rows.find((r) => items[r[0]].file === a.file && r.every((j) => a.start >= items[j].start + items[j].len - EPS || items[j].start >= a.start + a.len - EPS))
    if (row) row.push(i)
    else rows.push([i])
  })
  return rows
}
