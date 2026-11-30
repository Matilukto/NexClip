import { describe, expect, it } from 'vitest'
import { BROKEN_LENGTH, pieceFrames, sceneLayout } from './scene-layout'

describe('sceneLayout', () => {
  it('a broken Scene that never opened holds BROKEN_LENGTH, so the Scenes after it keep a place', () => {
    const layout = sceneLayout([{ file: 'a.html', total: 1 }, { file: 'b.html', error: 'boom' }, { file: 'c.html', total: 2 }], 30)
    expect(layout.rows()).toEqual([
      { file: 'a.html', start: 0, end: 1, len: 1, first: 0, error: undefined },
      { file: 'b.html', start: 1, end: 1 + BROKEN_LENGTH, len: BROKEN_LENGTH, first: 0, error: 'boom' },
      { file: 'c.html', start: 1 + BROKEN_LENGTH, end: 3 + BROKEN_LENGTH, len: 2, first: 0, error: undefined },
    ])
    expect(layout.duration).toBe(3 + BROKEN_LENGTH)
  })

  it('a Scene that opened and then broke keeps its last good length', () => {
    const layout = sceneLayout([{ file: 'a.html', total: 2.5, error: 'boom' }, { file: 'b.html', total: 1 }], 30)
    expect(layout.rows().map((r) => [r.start, r.end, r.len])).toEqual([[0, 2.5, 2.5], [2.5, 3.5, 1]])
  })

  it('never changes once built, even when a Scene it was given changes later', () => {
    const b: { file: string; total?: number; error?: string } = { file: 'b.html' }
    const layout = sceneLayout([{ file: 'a.html', total: 1 }, b], 30)
    Object.assign(b, { total: 1, error: 'boom' })
    expect(layout.rows()[1]).toMatchObject({ len: 0, error: undefined })
    expect(layout.settled).toBe(false)
  })

  it('a loading Scene has no Frames, and scenesIn skips it', () => {
    const layout = sceneLayout([{ file: 'a.html', total: 1 }, { file: 'b.html' }, { file: 'c.html', total: 1 }], 30)
    expect(layout.rows()[1]).toMatchObject({ start: 1, end: 1, len: 0 })
    expect(layout.frames).toBe(60)
    expect(layout.settled).toBe(false)
    expect(layout.scenesIn({ start: 0.5, end: 1.5 })).toEqual(['a.html', 'c.html'])
    expect(layout.scenesIn({ start: 0.2, end: 0.5 })).toEqual(['a.html'])
  })

  describe('flag', () => {
    const opened = (...files: string[]) => files.map((file) => ({ file, total: 1 }))

    it('a Note whose Scene is gone', () => {
      expect(sceneLayout(opened('a.html'), 30).flag({ scene: 'x.html', sceneTime: 0 })).toBe('Scene not in the Project')
    })

    it('a span whose crossed Scenes are no longer neighbours', () => {
      const span = { scene: 'a.html', scenes: ['a.html', 'b.html'], sceneTime: 0.5 }
      expect(sceneLayout(opened('b.html', 'a.html'), 30).flag(span, { start: 1.5, end: 2 })).toBe('Scenes around this span changed')
      expect(sceneLayout(opened('a.html', 'b.html'), 30).flag(span, { start: 0.5, end: 1.5 })).toBe('')
    })

    it('past its Scene end, only once that Scene opened', () => {
      const late = { scene: 'a.html', sceneTime: 1.2 }
      expect(sceneLayout(opened('a.html', 'b.html'), 30).flag(late)).toBe('past its Scene end')
      expect(sceneLayout([{ file: 'a.html', total: 1 }], 30).flag({ scene: 'a.html', sceneTime: 29 / 30 })).toBe('')
      expect(sceneLayout([{ file: 'a.html' }, { file: 'b.html', total: 1 }], 30).flag(late)).toBe('') // loading
      expect(sceneLayout([{ file: 'a.html', error: 'boom' }], 30).flag(late)).toBe('') // never opened
      expect(sceneLayout([{ file: 'a.html', total: 1, error: 'boom' }], 30).flag(late)).toBe('') // broke after opening
    })

    it('a span past the Project end, only once every Scene opened or failed', () => {
      const span = { scene: 'a.html', scenes: ['a.html', 'b.html'], sceneTime: 0.5 }
      const far = { start: 0.5, end: 2.5 }
      expect(sceneLayout(opened('a.html', 'b.html'), 30).flag(span, far)).toBe('past the Project end')
      expect(sceneLayout(opened('a.html', 'b.html'), 30).flag(span, { start: 0.5, end: 2 })).toBe('')
      expect(sceneLayout([{ file: 'a.html', total: 1 }, { file: 'b.html', error: 'boom' }], 30).flag(span, far)).toBe('past the Project end')
      expect(sceneLayout([{ file: 'a.html', total: 1 }, { file: 'b.html' }], 30).flag(span, far)).toBe('') // b still loading
    })
  })

  it('a span on a Scene listed twice stays on the copy its scenes follow; other Notes take the first copy', () => {
    const layout = sceneLayout([{ file: 'a.html', total: 1 }, { file: 'b.html', total: 1 }, { file: 'a.html', total: 1 }, { file: 'c.html', total: 1 }], 30)
    expect(layout.noteTime({ scene: 'a.html', scenes: ['a.html', 'c.html'], sceneTime: 0.2 })).toBeCloseTo(2.2)
    expect(layout.noteTime({ scene: 'a.html', sceneTime: 0.2 })).toBeCloseTo(0.2)
    expect(layout.noteTime({ scene: 'x.html', sceneTime: 0.2 })).toBeNaN()
  })

  it('locates a Project time in a Scene by file', () => {
    const layout = sceneLayout([{ file: 'a.html', total: 1 }, { file: 'b.html', total: 1 }], 30)
    expect(layout.locate(1.5)).toEqual({ scene: 1, file: 'b.html', sceneTime: 0.5 })
    expect(layout.frameAt(1.5)).toBe(45)
    expect([layout.sceneStart(1), layout.sceneEnd(1)]).toEqual([1, 2])
  })
})

describe('Scene pieces', () => {
  it('pieces that meet never repeat or skip a Frame', () => {
    const at = 1.234
    const a = pieceFrames({ file: 'a', to: at }, 3, 30)
    const b = pieceFrames({ file: 'a', from: at }, 3, 30)
    expect([a.first, a.count, b.first, b.count]).toEqual([0, 38, 38, 52])
  })

  it('a to past the end stops at the end; a from at or past it is an error', () => {
    expect(pieceFrames({ file: 'a', to: 9 }, 2, 30)).toEqual({ first: 0, count: 60 })
    expect(pieceFrames({ file: 'a', from: 2 }, 2, 30).error).toMatch(/starts at 2s/)
    expect(pieceFrames({ file: 'a', from: 0.01, to: 0.02 }, 2, 30).error).toMatch(/shorter than one Frame/)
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
    expect(l.rows()[0]).toMatchObject({ len: 1, error: undefined })
    expect(l.rows()[1]).toMatchObject({ len: BROKEN_LENGTH, error: expect.stringMatching(/a.html: starts at 4s/) })
  })
})

describe('Notes and Scene pieces', () => {
  const pieces = [{ file: 'a.html', to: 2, total: 6 }, { file: 'a.html', from: 4, total: 6 }, { file: 'b.html', total: 2 }]
  const cut = sceneLayout(pieces, 30)

  it('a Note moves to the piece that holds its time', () => {
    expect(cut.noteTime({ scene: 'a.html', sceneTime: 5 })).toBeCloseTo(3)
    expect(cut.flag({ scene: 'a.html', sceneTime: 5 })).toBe('')
  })

  it('a Note on a removed part is cut from video, and has no time', () => {
    expect(cut.noteTime({ scene: 'a.html', sceneTime: 3 })).toBeNaN()
    expect(cut.flag({ scene: 'a.html', sceneTime: 3 })).toBe('cut from video')
    expect(cut.flag({ scene: 'a.html', sceneTime: 3 }, { start: NaN, end: NaN })).toBe('cut from video')
    expect(cut.flag({ scene: 'a.html', sceneTime: 7 })).toBe('past its Scene end')
  })

  it('restoring the whole list brings the Note back where it was', () => {
    const note = { scene: 'a.html', sceneTime: 5 }
    const gone = sceneLayout([pieces[0], pieces[2]], 30)
    expect(gone.noteTime(note)).toBeNaN()
    expect(sceneLayout(pieces, 30).noteTime(note)).toBe(cut.noteTime(note))
  })

  it('splitting a Scene does not break a span over a cut between Scenes', () => {
    const split = sceneLayout([{ file: 'a.html', to: 1, total: 2 }, { file: 'a.html', from: 1, total: 2 }, { file: 'b.html', total: 2 }], 30)
    const note = { scene: 'a.html', scenes: ['a.html', 'b.html'], sceneTime: 1.5 }
    expect(split.noteTime(note)).toBeCloseTo(1.5)
    expect(split.flag(note, { start: 1.5, end: 2.5 })).toBe('')
    expect(split.scenesIn({ start: 0.5, end: 2.5 })).toEqual(['a.html', 'b.html'])
    // The span's start is in the first of the split pieces, which is not the one next to b.html.
    const early = { scene: 'a.html', scenes: ['a.html', 'b.html'], sceneTime: 0.5 }
    expect(split.noteTime(early)).toBeCloseTo(0.5)
    expect(split.flag(early, { start: 0.5, end: 2.5 })).toBe('')
  })

  it('a span that lost part of its content is partly cut', () => {
    expect(cut.flag({ scene: 'a.html', sceneTime: 1.5 }, { start: 1.5, end: 2.5 })).toBe('partly cut')
    expect(cut.flag({ scene: 'a.html', sceneTime: 1 }, { start: 1, end: 2 })).toBe('') // ends where the piece does
  })

  it('an older span on a Scene listed twice still resolves', () => {
    const twice = sceneLayout([{ file: 'a.html', total: 1 }, { file: 'a.html', total: 1 }], 30)
    expect(twice.flag({ scene: 'a.html', scenes: ['a.html', 'a.html'], sceneTime: 0.5 }, { start: 0.5, end: 1.5 })).toBe('')
  })
})
