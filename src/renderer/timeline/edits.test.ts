import { describe, expect, it } from 'vitest'
import { audioRows, deleteAudio, deleteScene, moveScene, splitAudio, splitScene, trimAudio, trimScene } from './edits'

const a = { file: 'a.html' }
const b = { file: 'b.html' }
const m = { file: 'm.wav', start: 1, volume: 0.5 }

describe('Scene pieces', () => {
  it('splits at a Frame, and not on the first Frame', () => {
    expect(splitScene([a], 0, 60, 6, 30)).toEqual([{ file: 'a.html', to: 2 }, { file: 'a.html', from: 2 }])
    expect(splitScene([a], 0, 0, 6, 30)).toBeNull()
    expect(splitScene([a], 0, 180, 6, 30)).toBeNull()
  })

  it('splits inside a piece, counting from its first Frame, and leaves the others', () => {
    const list = [b, { file: 'a.html', from: 2, to: 4 }]
    expect(splitScene(list, 1, 30, 6, 30)).toEqual([b, { file: 'a.html', from: 2, to: 3 }, { file: 'a.html', from: 3, to: 4 }])
    expect(list).toEqual([b, { file: 'a.html', from: 2, to: 4 }]) // the list it was given is not changed
  })

  it('writes whole-Frame times over ones that fall between Frames', () => {
    expect(splitScene([{ file: 'a.html', from: 1.234, to: 9 }], 0, 30, 6, 30)).toEqual([
      { file: 'a.html', from: 38 / 30, to: 68 / 30 },
      { file: 'a.html', from: 68 / 30 }, // a to past the end is the end: left out
    ])
  })

  it('keeps at least one Scene piece', () => {
    expect(deleteScene([a], 0)).toBeNull()
    expect(deleteScene([a, b], 0)).toEqual([b])
  })

  it('trims inside the source, at least one Frame, and drops a restored end', () => {
    expect(trimScene([a], 0, 'to', 60, 6, 30)).toEqual([{ file: 'a.html', to: 2 }])
    expect(trimScene([{ file: 'a.html', to: 2 }], 0, 'to', 999, 6, 30)).toEqual([a])
    expect(trimScene([{ file: 'a.html', to: 2 }], 0, 'from', 999, 6, 30)).toEqual([{ file: 'a.html', from: 59 / 30, to: 2 }])
    expect(trimScene([{ file: 'a.html', from: 2 }], 0, 'from', -5, 6, 30)).toEqual([a])
    expect(trimScene([{ file: 'a.html', from: 2 }], 0, 'to', 0, 6, 30)).toEqual([{ file: 'a.html', from: 2, to: 61 / 30 }])
  })

  it('never cuts or trims a piece that keeps no Frame', () => {
    const gone = [{ file: 'a.html', from: 9 }]
    expect(splitScene(gone, 0, 1, 6, 30)).toBeNull()
    expect(trimScene(gone, 0, 'from', 0, 6, 30)).toEqual(gone)
  })

  it('moves a piece', () => {
    expect(moveScene([a, b], 1, 0)).toEqual([b, a])
    expect(moveScene([a, b, { file: 'c.html' }], 0, 2)).toEqual([b, { file: 'c.html' }, a])
  })
})

describe('sound pieces', () => {
  it('splits a sound without moving what is heard', () => {
    expect(splitAudio([m], 0, 3, 10, 30)).toEqual([{ ...m, to: 2 }, { ...m, start: 3, from: 2 }])
    expect(splitAudio([m], 0, 1, 10, 30)).toBeNull()
    expect(splitAudio([m], 0, 11, 10, 30)).toBeNull()
    expect(splitAudio([m], 0, 0.5, 10, 30)).toBeNull()
  })

  it('keeps what is heard when a start falls between Frames', () => {
    const [left, right] = splitAudio([{ ...m, start: 1.01 }], 0, 3, 10, 30)!
    // The second part still plays source second s at Project time start + s.
    expect(right.start - right.from!).toBeCloseTo(1.01, 10)
    expect(left.to).toBe(right.from)
    expect(right.from! * 30).toBeCloseTo(Math.round(right.from! * 30), 8)
  })

  it('a left trim moves start with it, and stops at Project time 0', () => {
    expect(trimAudio([m], 0, 'from', 3, 10, 30)).toEqual([{ ...m, start: 3, from: 2 }])
    expect(trimAudio([{ ...m, from: 5 }], 0, 'from', -9, 10, 30)).toEqual([{ ...m, start: 0, from: 4 }])
    expect(trimAudio([{ ...m, from: 2, start: 3 }], 0, 'from', 0, 10, 30)).toEqual([m]) // restored: no from left
  })

  it('a right trim stays inside the file and keeps at least one Frame', () => {
    expect(trimAudio([m], 0, 'to', 3, 10, 30)).toEqual([{ ...m, to: 2 }])
    expect(trimAudio([{ ...m, to: 2 }], 0, 'to', 99, 10, 30)).toEqual([m])
    expect(trimAudio([m], 0, 'to', 0, 10, 30)).toEqual([{ ...m, to: 1 / 30 }])
  })

  it('deletes only that piece', () => {
    expect(deleteAudio([m, { ...m, start: 5 }], 0)).toEqual([{ ...m, start: 5 }])
  })

  it('pieces of one file share a row unless they overlap', () => {
    expect(audioRows([{ file: 'm', start: 0, len: 2 }, { file: 'x', start: 5, len: 1 }, { file: 'm', start: 2, len: 2 }, { file: 'm', start: 1, len: 2 }])).toEqual([[0, 2], [1], [3]])
  })
})
