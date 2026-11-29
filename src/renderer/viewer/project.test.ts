import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseProject, serializeScene } from './project'

describe('parseProject', () => {
  it('reads Design size, fps and Scenes', () => {
    expect(parseProject({ size: { w: 1080, h: 1920 }, fps: 30, scenes: ['scene-1.html'] })).toEqual({
      size: { w: 1080, h: 1920 },
      fps: 30,
      scenes: [{ file: 'scene-1.html' }],
      audio: [],
    })
  })

  it('defaults fps to 30', () => {
    expect(parseProject({ size: { w: 1080, h: 1920 }, scenes: ['a.html'] }).fps).toBe(30)
  })

  it('rejects an odd Design size', () => {
    expect(() => parseProject({ size: { w: 1081, h: 1920 }, scenes: ['a.html'] })).toThrow(/even/)
  })

  it('rejects fps other than 30 or 60', () => {
    expect(() => parseProject({ size: { w: 1080, h: 1920 }, fps: 24, scenes: ['a.html'] })).toThrow(/fps/)
  })

  const base = { size: { w: 200, h: 200 } }

  it('reads whole Scenes and Scene pieces', () => {
    expect(parseProject({ ...base, scenes: ['a.html', { file: 'a.html', from: 4 }] }).scenes).toEqual([{ file: 'a.html' }, { file: 'a.html', from: 4 }])
  })

  it('rejects bad pieces, naming the key', () => {
    for (const [piece, msg] of [
      ['', /scenes\[0\]/], [{}, /scenes\[0\]\.file/], [{ file: '' }, /scenes\[0\]\.file/], [{ file: '../a.html' }, /inside the Project/],
      [{ file: 'a.html', from: -1 }, /scenes\[0\]\.from/], [{ file: 'a.html', from: '1' }, /scenes\[0\]\.from/],
      [{ file: 'a.html', from: 2, to: 2 }, /scenes\[0\]\.to/], [{ file: 'a.html', to: Infinity }, /scenes\[0\]\.to/], [7, /scenes\[0\]/],
    ] as const) expect(() => parseProject({ ...base, scenes: [piece] }), JSON.stringify(piece)).toThrow(msg)
  })

  it('reads sound from and to', () => {
    const audio = [{ file: 'm.mp3', start: 5, from: 8, to: 9 }]
    expect(parseProject({ ...base, scenes: ['a.html'], audio }).audio).toEqual([{ ...audio[0], volume: 1 }])
    expect(() => parseProject({ ...base, scenes: ['a.html'], audio: [{ ...audio[0], to: 8 }] })).toThrow(/audio\[0\]\.to/)
    expect(() => parseProject({ ...base, scenes: ['a.html'], audio: [{ ...audio[0], from: -1 }] })).toThrow(/audio\[0\]\.from/)
  })

  it('writes a whole Scene as its file name', () => {
    expect([serializeScene({ file: 'a.html' }), serializeScene({ file: 'a.html', to: 2 })]).toEqual(['a.html', { file: 'a.html', to: 2 }])
  })

  it('rejects Scenes outside the Project folder', () => {
    for (const bad of ['../index.html', '/index.html', 'a/../../x.html', 'a\\b.html'])
      expect(() => parseProject({ size: { w: 1080, h: 1920 }, scenes: [bad] }), bad).toThrow(/inside the Project/)
    expect(parseProject({ size: { w: 1080, h: 1920 }, scenes: ['scenes/intro.html'] }).scenes).toEqual([{ file: 'scenes/intro.html' }])
  })

  it('reads an optional name', () => {
    expect(parseProject({ name: 'Launch reel', size: { w: 1080, h: 1920 }, scenes: ['a.html'] }).name).toBe('Launch reel')
    expect(parseProject({ size: { w: 1080, h: 1920 }, scenes: ['a.html'] }).name).toBeUndefined()
    expect(() => parseProject({ name: 7, size: { w: 1080, h: 1920 }, scenes: ['a.html'] })).toThrow(/name/)
  })

  it('rejects a Project with no Scenes', () => {
    expect(() => parseProject({ size: { w: 1080, h: 1920 }, scenes: [] })).toThrow(/Scene/)
  })

  it('reads an optional audio list, start in Project time, volume defaulting to 1', () => {
    const audio = [{ file: 'music.mp3', start: 0 }, { file: 'sfx/hit.wav', start: 2.5, volume: 0.4 }]
    expect(parseProject({ size: { w: 1080, h: 1920 }, scenes: ['a.html'], audio }).audio).toEqual([
      { file: 'music.mp3', start: 0, volume: 1 },
      { file: 'sfx/hit.wav', start: 2.5, volume: 0.4 },
    ])
    expect(parseProject({ size: { w: 1080, h: 1920 }, scenes: ['a.html'] }).audio).toEqual([])
  })

  it('rejects invalid audio, naming the key', () => {
    const bad: [unknown, RegExp][] = [
      [{ file: 'a.mp3' }, /audio\[0\]\.start/],
      [{ file: 'a.mp3', start: -1 }, /audio\[0\]\.start/],
      [{ file: 'a.mp3', start: '1' }, /audio\[0\]\.start/],
      [{ file: 'a.mp3', start: 0, volume: 1.5 }, /audio\[0\]\.volume/],
      [{ file: 'a.mp3', start: 0, volume: -0.1 }, /audio\[0\]\.volume/],
      [{ file: 'a.mp3', start: 0, volume: Number.NaN }, /audio\[0\]\.volume/],
      [{ start: 0 }, /audio\[0\]\.file/],
      [{ file: '../a.mp3', start: 0 }, /audio\[0\]\.file.*inside the Project/],
      [{ file: 'C:\\a.mp3', start: 0 }, /audio\[0\]\.file.*inside the Project/],
      ['a.mp3', /audio\[0\]/],
    ]
    for (const [item, msg] of bad)
      expect(() => parseProject({ size: { w: 1080, h: 1920 }, scenes: ['a.html'], audio: [item] }), JSON.stringify(item)).toThrow(msg)
    expect(() => parseProject({ size: { w: 1080, h: 1920 }, scenes: ['a.html'], audio: 'a.mp3' })).toThrow(/"audio"/)
  })

  it('still accepts examples/hello unchanged', () => {
    const json = JSON.parse(readFileSync(resolve(__dirname, '../../../examples/hello/project.json'), 'utf8'))
    expect(parseProject(json)).toEqual({ size: { w: 1080, h: 1920 }, fps: 30, scenes: [{ file: 'hello.html' }], audio: [] })
  })
})
