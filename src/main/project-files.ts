import { constants, statSync } from 'node:fs'
import { copyFile, lstat, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { basename, extname, join, relative, sep } from 'node:path'
import { parseProject, serializeScene } from '../renderer/viewer/project'
import { staysUnder } from './file-under'
import { lastOwnWrite, writeOwned } from './owned-writes'
import { MAX_LISTED } from '../renderer/files/kind'

const MAX_FILE = 2 ** 30 // a whole audio file is decoded in memory; an hour of 48 kHz stereo WAV is ~700 MB
const MAX_PROJECT_JSON = 2 ** 20
const CHANGED_OUTSIDE = 'project.json changed outside NexClip. It was reloaded; make the edit again'

/**
 * Copies a file dropped on the window into the Project folder, any kind, and returns its name there. A name already taken
 * gets -2, -3... (the copy itself refuses to overwrite, so a file appearing meanwhile is safe too). A file already inside
 * the Project is not copied again (copied: false): its path in the Project comes back.
 */
export async function copyIn(dir: string, src: string): Promise<{ name: string; copied: boolean }> {
  const name = basename(src)
  const found = await stat(src).catch(() => null)
  if (found?.isDirectory()) throw new Error(`${name} is a folder. Drop it alone to open it as a Project`)
  if (!found?.isFile()) throw new Error(`${name} is not a file`)
  if (found.size > MAX_FILE) throw new Error(`${name} is over 1 GB`)
  const [real, root] = [await realpath(src), await realpath(dir)]
  if (real.startsWith(root + sep)) return { name: relative(root, real).split(sep).join('/'), copied: false }
  const ext = extname(name)
  for (let i = 1; i < 1000; i++) {
    const to = i === 1 ? name : `${name.slice(0, name.length - ext.length)}-${i}${ext}`
    try {
      await copyFile(src, join(dir, to), constants.COPYFILE_EXCL)
      return { name: to, copied: true }
    } catch (e) {
      // Taken by a file (EEXIST), a folder or a link (EPERM / EISDIR on Windows): try the next name.
      if (!(await lstat(join(dir, to)).catch(() => null))) throw e
    }
  }
  throw new Error(`Too many files named like ${name} in the Project`)
}

/** What a drop on the window does: one folder opens as a Project, anything else is copied in. */
export function readDrop(paths: unknown): { open: string } | { copy: string[] } {
  if (!Array.isArray(paths) || !paths.length || !paths.every((p) => typeof p === 'string' && p)) throw new Error('Drop files or a Project folder from disk')
  const one = paths.length === 1 && statSync(paths[0], { throwIfNoEntry: false })?.isDirectory()
  return one ? { open: paths[0] } : { copy: paths }
}

/**
 * Every file in the Project folder, '/'-separated and sorted, but the app's own (project.json, notes.json, notes/ and
 * their temp files), hidden ones (.git) and node_modules. Links are not followed, so nothing outside the Project is
 * listed. At most MAX_LISTED + 1: one more says the list was cut. A subfolder that cannot be read is left out.
 */
export async function listFiles(dir: string) {
  const found: string[] = []
  const walk = async (at: string) => {
    const entries = await readdir(join(dir, at), { withFileTypes: true }).catch((e) => {
      if (at) return [] // unreadable, or deleted mid-walk: the rest of the Project still lists
      throw e
    })
    for (const d of entries) {
      const path = at ? `${at}/${d.name}` : d.name
      if (found.length > MAX_LISTED || d.name.startsWith('.') || d.name === 'node_modules') continue
      if (/^(project\.json|notes\.json|notes)$|^(project|notes)\.json\..*\.tmp$/.test(path)) continue
      if (d.isDirectory()) await walk(path)
      else if (d.isFile()) found.push(path)
    }
  }
  await walk('')
  return found.sort()
}

let writing: Promise<unknown> = Promise.resolve()

/**
 * Saves a Timeline edit: project.json's `scenes` and `audio`, merged into the file as it is on disk now, so every other
 * key stays as Claude wrote it. `base` is the Timeline the edit started from: when the disk's no longer matches it,
 * someone else changed it, and the edit is refused rather than written over theirs. Also refuses a Timeline parseProject
 * refuses, a file that leads outside the Project (by name or by a link) and a project.json that is broken now. Calls run
 * one after another. Returns true when the file had changed since the app's own last write: the page's copy of the other
 * keys may be older, so it must read the file again.
 */
export function writeTimeline(dir: string, base: unknown, next: unknown): Promise<boolean> {
  const run = writing.then(() => setTimeline(dir, base, next))
  writing = run.catch(() => {})
  return run
}

// The two keys the app writes. Anything else the page sends is ignored.
const timelineOf = (v: unknown) => {
  const { scenes, audio } = (v ?? {}) as Record<string, unknown>
  return { scenes, audio }
}

async function setTimeline(dir: string, base: unknown, next: unknown) {
  const file = join(dir, 'project.json')
  if (!staysUnder(dir, file)) throw new Error('project.json links outside the Project')
  const before = await readFile(file, 'utf8').catch(() => '')
  let json: Record<string, unknown>
  let disk: ReturnType<typeof parseProject>
  try {
    json = JSON.parse(before)
    disk = parseProject(json)
  } catch {
    throw new Error('project.json has an error. Fix it, save, then try again')
  }
  // Both parsed, so key order and short forms do not count as a change.
  const lists = (p: ReturnType<typeof parseProject>) => JSON.stringify([p.scenes, p.audio])
  if (lists(disk) !== lists(parseProject({ ...json, ...timelineOf(base) }))) throw new Error(CHANGED_OUTSIDE)
  const { scenes, audio } = parseProject({ ...json, ...timelineOf(next) })
  for (const [kind, list] of [['Scene', scenes], ['Audio', audio]] as const) {
    const away = list.find((x) => !staysUnder(dir, join(dir, x.file)))
    if (away) throw new Error(`${kind} file ${away.file} is outside the Project`)
  }
  const text = JSON.stringify({ ...json, scenes: scenes.map(serializeScene), audio }, null, 2) + '\n'
  if (Buffer.byteLength(text) > MAX_PROJECT_JSON) throw new Error('project.json would be too large')
  const stale = before !== lastOwnWrite(file)
  await writeOwned(file, text)
  return stale
}
