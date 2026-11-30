import { expect, it } from 'vitest'
import { createHistory } from './history'

it('undo and redo walk the edits; a new edit drops redo; clear forgets all', () => {
  const h = createHistory<number>()
  h.push(1)
  h.push(2)
  expect(h.undo(3)).toBe(2)
  expect(h.redo(2)).toBe(3)
  expect(h.undo(3)).toBe(2)
  h.push(2)
  expect(h.canRedo).toBe(false)
  expect(h.redo(4)).toBeNull()
  h.clear()
  expect([h.canUndo, h.undo(9)]).toEqual([false, null])
})
