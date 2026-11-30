/** Undo and redo: each edit pushes what there was before it. */
export function createHistory<T>() {
  const past: T[] = []
  const future: T[] = []
  const step = (from: T[], to: T[], now: T) => {
    if (!from.length) return null
    to.push(now)
    return from.pop()!
  }
  return {
    /** An edit was made over `before`. What could be redone is gone. */
    push(before: T) {
      past.push(before)
      future.length = 0
    },
    /** What to go back to from `now`, or null. */
    undo: (now: T) => step(past, future, now),
    redo: (now: T) => step(future, past, now),
    clear() {
      past.length = future.length = 0
    },
    get canUndo() {
      return past.length > 0
    },
    get canRedo() {
      return future.length > 0
    },
  }
}
