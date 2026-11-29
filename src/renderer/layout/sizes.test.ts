import { describe, expect, it } from 'vitest'
import { fitSizes, parseSizes } from './sizes'

describe('parseSizes', () => {
  it('keeps finite positive numbers and drops everything else', () => {
    expect(parseSizes('{"side":300,"notes":"wide","timeline":-4,"x":1}')).toEqual({ side: 300 })
    for (const bad of [null, '', '{ nope', 'null', '[1]', '7']) expect(parseSizes(bad), String(bad)).toEqual({})
  })
})

describe('fitSizes', () => {
  const big = { w: 1855, h: 900 }
  it('gives defaults, with an automatic Timeline', () => {
    expect(fitSizes({}, big, 200)).toEqual({ side: 240, notes: 290, timeline: null })
  })
  it('holds each panel inside its limits', () => {
    expect(fitSizes({ side: 10, notes: 9000 }, big, 200)).toMatchObject({ side: 180, notes: 480 })
  })
  it('shrinks Notes, then the left column, to keep the preview column 390 px wide', () => {
    // 952 is main's content width in the smallest window, 1000 px.
    expect(fitSizes({ side: 420, notes: 480 }, { w: 952, h: 600 }, 200)).toMatchObject({ side: 290, notes: 240 })
    expect(fitSizes({}, { w: 952, h: 600 }, 200)).toMatchObject({ side: 240, notes: 290 })
  })
  it('keeps the preview 300 px tall and the Timeline no shorter than its fixed rows', () => {
    expect(fitSizes({ timeline: 900 }, { w: 952, h: 600 }, 200).timeline).toBe(284) // 600 - 16 - 300
    expect(fitSizes({ timeline: 20 }, big, 200).timeline).toBe(200)
    expect(fitSizes({ timeline: 900 }, { w: 952, h: 400 }, 200).timeline).toBe(200) // fixed rows win
  })
  it('does not change what was saved', () => {
    const saved = { side: 420 }
    fitSizes(saved, { w: 952, h: 600 }, 200)
    expect(saved).toEqual({ side: 420 })
  })
})
