export type Size = { w: number; h: number }
/** A piece of a Scene: the part of `file` from `from` to `to` (Scene time seconds). Neither: the whole Scene. */
export type ScenePiece = { file: string; from?: number; to?: number }
/** An Audio file: `file` inside the Project folder, played from `start` (Project time) at `volume` 0..1; `from` and `to` (seconds inside the file) keep part of it. */
export type Audio = { file: string; start: number; volume: number; from?: number; to?: number }
export type Project = { name?: string; size: Size; fps: 30 | 60; scenes: ScenePiece[]; audio: Audio[] }
/** What the Timeline edits: the two lists of project.json the app writes. */
export type Timeline = Pick<Project, 'scenes' | 'audio'>

/** How project.json lists a Scene piece: a whole Scene by its file name alone. */
export const serializeScene = (p: ScenePiece): string | ScenePiece => (p.from === undefined && p.to === undefined ? p.file : p)

/** The Design size at ?scale=k: each side rounded to an even number, as H.264 needs (ADR 0001). */
export const scaleSize = (size: Size, k: number): Size => ({ w: 2 * Math.round((size.w * k) / 2), h: 2 * Math.round((size.h * k) / 2) })

const even = (n: unknown) => Number.isInteger(n) && (n as number) > 0 && (n as number) % 2 === 0
// A path that could leave the Project folder; every file project.json names is served from inside it.
const outside = (f: string) => f.startsWith('/') || f.includes('\\') || f.split('/').includes('..')
const isNumber = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** Validates a parsed project.json. Throws with a message fit to show the user. */
export function parseProject(json: any): Project {
  const { name, size, fps = 30, scenes, audio = [] } = json ?? {}
  if (name !== undefined && (typeof name !== 'string' || !name.trim())) throw new Error('project.json: "name" must be non-empty text')
  if (!even(size?.w) || !even(size?.h)) throw new Error('project.json: size {w, h} must be positive even numbers')
  if (fps !== 30 && fps !== 60) throw new Error(`project.json: fps must be 30 or 60, got ${fps}`)
  if (!Array.isArray(scenes) || !scenes.length) throw new Error('project.json: "scenes" must list at least one Scene file name')
  const pieces = scenes.map(parseScene)
  if (!Array.isArray(audio)) throw new Error('project.json: "audio" must be a list of {file, start, volume}')
  return { name, size: { w: size.w, h: size.h }, fps, scenes: pieces, audio: audio.map(parseAudio) }
}

/** The from and to of a piece, each left out when project.json leaves it out. */
function parseRange({ from, to }: any, key: string): { from?: number; to?: number } {
  if (from !== undefined && (!isNumber(from) || from < 0)) throw new Error(`${key}.from must be seconds, 0 or more`)
  if (to !== undefined && (!isNumber(to) || to <= (from ?? 0))) throw new Error(`${key}.to must be seconds, more than from`)
  return { ...(from !== undefined && { from }), ...(to !== undefined && { to }) }
}

function parseScene(s: any, i: number): ScenePiece {
  const key = `project.json: scenes[${i}]`
  const whole = typeof s === 'string'
  if (whole ? !s : typeof s !== 'object' || !s) throw new Error(`${key} must be a Scene file name or {file, from, to}`)
  const file = whole ? s : s.file
  if (typeof file !== 'string' || !file) throw new Error(`${key}.file must name a Scene file`)
  if (outside(file)) throw new Error(`project.json: Scene "${file}" must be a file inside the Project folder`)
  return { file, ...(!whole && parseRange(s, key)) }
}

function parseAudio(a: any, i: number): Audio {
  const key = `project.json: audio[${i}]`
  if (typeof a !== 'object' || !a) throw new Error(`${key} must be {file, start, volume}`)
  const { file, start, volume = 1 } = a
  if (typeof file !== 'string' || !file) throw new Error(`${key}.file must name an Audio file`)
  if (outside(file)) throw new Error(`${key}.file "${file}" must be a file inside the Project folder`)
  if (!isNumber(start) || start < 0) throw new Error(`${key}.start must be seconds of Project time, 0 or more`)
  if (!isNumber(volume) || volume < 0 || volume > 1) throw new Error(`${key}.volume must be 0 to 1`)
  return { file, start, volume, ...parseRange(a, key) }
}
