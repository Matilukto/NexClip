/** The panel sizes the owner dragged to, in px. A missing one is its default. */
export type Sizes = { side?: number; notes?: number; timeline?: number }

export const LIMITS = {
  side: { min: 180, max: 420, def: 240 },
  notes: { min: 240, max: 480, def: 290 },
  centerMin: 390, // the preview column: what the smallest window (1000 px) gives it at the default widths
  previewMin: 300, // the preview window's height
  gap: 16, // main's grid gap (app.css)
}
const KEYS = ['side', 'notes', 'timeline'] as const

const clamp = (v: number, min: number, max: number) => Math.min(Math.max(v, min), max)

/** Saved sizes as stored; anything that is not a positive number is dropped. */
export function parseSizes(raw: string | null): Sizes {
  let json: unknown
  try {
    json = JSON.parse(raw ?? '')
  } catch {
    return {}
  }
  const found: Sizes = {}
  for (const key of KEYS) {
    const v = (json as Sizes | null)?.[key]
    if (typeof v === 'number' && Number.isFinite(v) && v > 0) found[key] = v
  }
  return found
}

/**
 * What to show for the saved sizes in a `room` (main's content box): each panel inside its limits, Notes then the left
 * column giving way so the preview column keeps its width. timeline null: automatic. Never changes `saved`.
 */
export function fitSizes(saved: Sizes, room: { w: number; h: number }, timelineMin: number) {
  let side = clamp(saved.side ?? LIMITS.side.def, LIMITS.side.min, LIMITS.side.max)
  let notes = clamp(saved.notes ?? LIMITS.notes.def, LIMITS.notes.min, LIMITS.notes.max)
  let over = side + notes + 2 * LIMITS.gap + LIMITS.centerMin - room.w
  if (over > 0) {
    const fromNotes = Math.min(over, notes - LIMITS.notes.min)
    notes -= fromNotes
    side -= Math.min(over - fromNotes, side - LIMITS.side.min)
  }
  const timelineMax = room.h - LIMITS.gap - LIMITS.previewMin
  const timeline = saved.timeline === undefined ? null : Math.max(timelineMin, Math.min(saved.timeline, timelineMax))
  return { side, notes, timeline }
}
