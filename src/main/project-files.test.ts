import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { copyIn, listFiles, readDrop, writeTimeline } from './project-files'
import { MAX_LISTED } from '../renderer/files/kind'
import { ownWrite } from './owned-writes'

const temp = (name: string) => mkdtempSync(join(tmpdir(), `nexclip-${name}-`))
const PROJECT = { name: 'P', size: { w: 200, h: 200 }, fps: 30, scenes: ['a.html'], extra: { kept: true } }
function project(json: unknown = PROJECT) {
  const dir = temp('media')
  writeFileSync(join(dir, 'project.json'), JSON.stringify(json))
  return dir
}
const read = (dir: string) => JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8'))

describe('copyIn', () => {
  it('copies any file into the Project; a name clash gets a suffix and never overwrites', async () => {
    const dir = project()
    const src = join(temp('src'), 'Tone.WAV')
    writeFileSync(src, 'new')
    writeFileSync(join(dir, 'Tone-2.WAV'), 'mine')
    const name = async (src: string) => (await copyIn(dir, src)).name
    expect(await copyIn(dir, src)).toEqual({ name: 'Tone.WAV', copied: true })
    expect(await name(src)).toBe('Tone-3.WAV')
    expect(readFileSync(join(dir, 'Tone-2.WAV'), 'utf8')).toBe('mine')
    expect(readFileSync(join(dir, 'Tone-3.WAV'), 'utf8')).toBe('new')
    const other = join(temp('src'), 'README')
    writeFileSync(other, 'x')
    expect(await name(other)).toBe('README')
    expect(await name(other)).toBe('README-2') // no extension: the suffix goes at the end
  })

  it('a file already in the Project folder is not copied again: its path there comes back', async () => {
    const dir = project()
    mkdirSync(join(dir, 'img'))
    writeFileSync(join(dir, 'img', 'logo.png'), 'x')
    expect(await copyIn(dir, join(dir, 'img', 'logo.png'))).toEqual({ name: 'img/logo.png', copied: false })
    expect(readdirSync(dir).sort()).toEqual(['img', 'project.json'])
  })

  it('a name taken by a folder gets a suffix too', async () => {
    const dir = project()
    mkdirSync(join(dir, 'notes'))
    const src = join(temp('src'), 'notes')
    writeFileSync(src, 'x')
    expect(await copyIn(dir, src)).toEqual({ name: 'notes-2', copied: true })
  })

  it('refuses a file over 1 GB', async () => {
    const src = join(temp('src'), 'huge.wav')
    truncateSync((writeFileSync(src, ''), src), 2 ** 30 + 1) // sparse on NTFS and ext4: no GB is written
    try {
      await expect(copyIn(project(), src)).rejects.toThrow('huge.wav is over 1 GB')
    } finally {
      rmSync(src)
    }
  })

  it('refuses a folder and a missing file', async () => {
    const dir = project()
    const src = temp('src')
    mkdirSync(join(src, 'loop.wav'))
    await expect(copyIn(dir, join(src, 'loop.wav'))).rejects.toThrow('loop.wav is a folder')
    await expect(copyIn(dir, join(src, 'gone.ogg'))).rejects.toThrow('gone.ogg is not a file')
    expect(readdirSync(dir)).toEqual(['project.json'])
  })
})

describe('readDrop', () => {
  it('one folder opens as a Project; files, or a folder among them, are copied (copyIn then refuses the folder)', () => {
    const dir = project()
    const file = join(dir, 'project.json')
    expect(readDrop([dir])).toEqual({ open: dir })
    expect(readDrop([file])).toEqual({ copy: [file] })
    expect(readDrop([dir, file])).toEqual({ copy: [dir, file] })
    for (const bad of [[], [''], 'C:/x', [1]]) expect(() => readDrop(bad)).toThrow('Drop files or a Project folder from disk')
  })
})

describe('listFiles', () => {
  it("lists every file in the Project but the app's own, hidden folders and anything behind a link", async () => {
    const dir = project()
    for (const d of ['img', 'notes', '.git', 'node_modules']) mkdirSync(join(dir, d))
    for (const f of ['a.html', 'click.wav', 'img/logo.png', 'notes.json', 'notes/note-1.png', '.git/HEAD', 'node_modules/x.js', '.swp', 'project.json.12-3.tmp', 'notes.json.12-4.tmp'])
      writeFileSync(join(dir, f), 'x')
    const out = temp('outside')
    writeFileSync(join(out, 'secret.txt'), 'x')
    symlinkSync(out, join(dir, 'link'), 'junction')
    expect(await listFiles(dir)).toEqual(['a.html', 'click.wav', 'img/logo.png'])
  })

  it('stops one past MAX_LISTED, so the panel can say the list was cut', async () => {
    const dir = project()
    for (let i = 0; i < MAX_LISTED + 5; i++) writeFileSync(join(dir, `f${i}.txt`), '')
    expect(await listFiles(dir)).toHaveLength(MAX_LISTED + 1)
  }, 30_000) // 2005 files on Windows passed the 5 s default under a full parallel run (1 in 3, #82)
})

describe('writeTimeline', () => {
  // PROJECT's Timeline as the page parsed it, and one with this audio list.
  const base = { scenes: [{ file: 'a.html' }], audio: [] }
  const withAudio = (audio: unknown) => ({ ...base, audio })
  const sound = (start: number) => ({ file: 'a.wav', start, volume: 1 })
  const text = (dir: string) => readFileSync(join(dir, 'project.json'), 'utf8')

  it("writes only project.json's scenes and audio, keeping every other key", async () => {
    const dir = project()
    await writeTimeline(dir, base, withAudio([{ ...sound(1.5), junk: 1 }]))
    expect(read(dir)).toEqual({ ...PROJECT, audio: [sound(1.5)] })
    expect(readdirSync(dir)).toEqual(['project.json']) // no temp file left
  })

  it('writes pieces, whole Scenes as names, and keeps other keys', async () => {
    const dir = project()
    await writeTimeline(dir, base, { scenes: [{ file: 'a.html', to: 1 }, { file: 'a.html' }], audio: [] })
    expect(read(dir)).toEqual({ ...PROJECT, scenes: [{ file: 'a.html', to: 1 }, 'a.html'], audio: [] })
  })

  it('refuses a list parseProject refuses or one naming a file outside the Project; the file is untouched', async () => {
    const dir = project()
    const before = text(dir)
    await expect(writeTimeline(dir, base, withAudio([sound(-1)]))).rejects.toThrow('audio[0].start')
    await expect(writeTimeline(dir, base, withAudio([{ file: '../a.wav', start: 0, volume: 1 }]))).rejects.toThrow('inside the Project folder')
    await expect(writeTimeline(dir, base, withAudio('all of them'))).rejects.toThrow('"audio" must be a list')
    await expect(writeTimeline(dir, base, { scenes: [], audio: [] })).rejects.toThrow('"scenes"')
    await expect(writeTimeline(dir, base, null)).rejects.toThrow()
    const out = temp('outside')
    writeFileSync(join(out, 'a.wav'), 'x')
    writeFileSync(join(out, 'a.html'), 'x')
    symlinkSync(out, join(dir, 'link'), 'junction')
    await expect(writeTimeline(dir, base, withAudio([{ file: 'link/a.wav', start: 0, volume: 1 }]))).rejects.toThrow('link/a.wav is outside the Project')
    await expect(writeTimeline(dir, base, { scenes: [{ file: 'link/a.html' }], audio: [] })).rejects.toThrow('link/a.html is outside the Project')
    expect(text(dir)).toBe(before)
  })

  it('never writes over a project.json that is broken now', async () => {
    const dir = project({ size: { w: 3, h: 200 }, scenes: ['a.html'] })
    await expect(writeTimeline(dir, base, base)).rejects.toThrow('project.json has an error')
    writeFileSync(join(dir, 'project.json'), '{ nope')
    await expect(writeTimeline(dir, base, base)).rejects.toThrow('project.json has an error')
    expect(text(dir)).toBe('{ nope')
  })

  it("refuses an edit made over an outside change, and leaves Claude's file as it is", async () => {
    const dir = project()
    for (const theirs of [{ ...PROJECT, scenes: ['a.html', 'b.html'] }, { ...PROJECT, audio: [sound(2)] }]) {
      writeFileSync(join(dir, 'project.json'), JSON.stringify(theirs))
      await expect(writeTimeline(dir, base, { scenes: [{ file: 'a.html', to: 1 }], audio: [] })).rejects.toThrow('changed outside NexClip')
      expect(text(dir)).toBe(JSON.stringify(theirs))
    }
  })

  it('takes another spelling of the same Timeline as unchanged', async () => {
    // Long forms, key order and a left-out volume say the same as the page's copy.
    const dir = project({ ...PROJECT, scenes: [{ file: 'a.html' }], audio: [{ start: 2, file: 'a.wav' }] })
    await writeTimeline(dir, withAudio([sound(2)]), base)
    expect(read(dir).audio).toEqual([])
  })

  it('accepts an outside change to other keys, and says to re-read; its own writes are marked', async () => {
    const dir = project()
    const file = join(dir, 'project.json')
    expect(await writeTimeline(dir, base, base)).toBe(true) // first write: the page's copy may be older than the disk
    expect(ownWrite(file)).toBe(true)
    expect(await writeTimeline(dir, base, withAudio([sound(0)]))).toBe(false)
    writeFileSync(file, JSON.stringify({ ...read(dir), name: 'Renamed' }))
    expect(ownWrite(file)).toBe(false)
    expect(await writeTimeline(dir, withAudio([sound(0)]), base)).toBe(true)
    expect(read(dir).name).toBe('Renamed')
  })

  it('quick edits land in order, each built on the one before', async () => {
    const dir = project()
    const edits = [base, ...[1, 2, 3, 4].map((s) => withAudio([sound(s)]))]
    await Promise.all(edits.slice(1).map((next, i) => writeTimeline(dir, edits[i], next)))
    expect(read(dir).audio[0].start).toBe(4)
  })
})
