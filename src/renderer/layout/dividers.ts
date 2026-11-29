import { $ } from '../dom'
import { fitSizes, LIMITS, parseSizes, type Sizes } from './sizes'

const STORE = 'nexclip-layout'
const STEP = 10 // px an arrow key moves a divider
const BIG_STEP = 50 // with Shift
const AUTO_SHARE = 0.4 // of main's height: as tall as the automatic Timeline gets
const ROW = 46 // px: a sound row and its margin (app.css .lanes > div)
const NEAR = 4 // px: a shorter move is a click, which must not overwrite a saved size a small window shows less of

// Storage may be blocked or empty: the layout then just uses its defaults.
const read = () => {
  try {
    return parseSizes(localStorage.getItem(STORE))
  } catch {
    return {}
  }
}
const write = (sizes: Sizes) => {
  try {
    localStorage.setItem(STORE, JSON.stringify(sizes))
  } catch (e) {
    console.error('[nexclip] could not save the panel sizes:', e)
  }
}

/**
 * The three dividers between the editor's panels: drag, arrow keys, or double-click for the default. What the owner set
 * is saved for every Project; a smaller window shows less of it without changing it. Applies CSS variables on `main`.
 */
export function wireDividers(main: HTMLElement) {
  const saved: Sizes = read()
  const side = main.querySelector<HTMLElement>('.side')!
  const notes = main.querySelector<HTMLElement>('.notes')!
  const timeline = $('timeline')
  const scroll = $('tl-scroll')
  const lanes = $('lanes')

  const room = () => {
    const css = getComputedStyle(main)
    const sum = (a: string, b: string) => parseFloat(a) + parseFloat(b)
    return { w: main.clientWidth - sum(css.paddingLeft, css.paddingRight), h: main.clientHeight - sum(css.paddingTop, css.paddingBottom) }
  }
  // Everything the Timeline keeps in view: its title bar, ruler, Note markers and Scene strip.
  const timelineMin = () => {
    const css = getComputedStyle(scroll)
    const bar = scroll.offsetHeight - scroll.clientHeight // the sideways scrollbar
    return timeline.offsetHeight - scroll.offsetHeight + bar + parseFloat(css.paddingTop) + parseFloat(css.paddingBottom) + lanes.offsetTop
  }
  const hasTimeline = () => !timeline.hidden && !scroll.hidden

  type Spec = {
    key: keyof Sizes
    id: string
    axis: 'x' | 'y'
    grows: 1 | -1 // which way along the axis makes the panel bigger
    panel: HTMLElement
    limits(): { min: number; max: number }
  }
  // A width may only take what the preview column can spare, so dragging one panel never pushes the other.
  const widthLimits = (key: 'side' | 'notes', other: HTMLElement) => () => {
    const spare = room().w - 2 * LIMITS.gap - LIMITS.centerMin - other.offsetWidth
    return { min: LIMITS[key].min, max: Math.max(LIMITS[key].min, Math.min(LIMITS[key].max, spare)) }
  }
  const specs: Spec[] = [
    { key: 'side', id: 'split-side', axis: 'x', grows: 1, panel: side, limits: widthLimits('side', notes) },
    { key: 'notes', id: 'split-notes', axis: 'x', grows: -1, panel: notes, limits: widthLimits('notes', side) },
    {
      key: 'timeline',
      id: 'split-timeline',
      axis: 'y',
      grows: -1,
      panel: timeline,
      limits: () => {
        const min = timelineMin()
        return { min, max: Math.max(min, room().h - LIMITS.gap - LIMITS.previewMin) }
      },
    },
  ]
  const sizeOf = ({ axis, panel }: Spec) => (axis === 'x' ? panel.offsetWidth : panel.offsetHeight)

  // Each divider sits in the middle of the gap beside its panel.
  const place = () => {
    for (const s of specs) {
      const el = $(s.id)
      el.hidden = s.key === 'timeline' && !hasTimeline()
      if (el.hidden) continue
      const p = s.panel
      const middle = LIMITS.gap / 2
      const at =
        s.key === 'side'
          ? { left: p.offsetLeft + p.offsetWidth + middle, top: p.offsetTop, width: 0, height: p.offsetHeight }
          : s.key === 'notes'
            ? { left: p.offsetLeft - middle, top: p.offsetTop, width: 0, height: p.offsetHeight }
            : { left: p.offsetLeft, top: p.offsetTop - middle, width: p.offsetWidth, height: 0 }
      el.style.left = `${at.left}px`
      el.style.top = `${at.top}px`
      el.style.width = at.width ? `${at.width}px` : ''
      el.style.height = at.height ? `${at.height}px` : ''
      const { min, max } = s.limits()
      el.setAttribute('aria-valuenow', String(Math.round(sizeOf(s))))
      el.setAttribute('aria-valuemin', String(Math.round(min)))
      el.setAttribute('aria-valuemax', String(Math.round(max)))
    }
  }

  const apply = () => {
    const area = room()
    const min = hasTimeline() ? timelineMin() : 0
    const fit = fitSizes(saved, area, min)
    main.style.setProperty('--side-w', `${fit.side}px`)
    main.style.setProperty('--notes-w', `${fit.notes}px`)
    // In Set-up state, or with no Project, the Timeline keeps its own height.
    if (fit.timeline === null || !hasTimeline()) main.style.removeProperty('--timeline-h')
    else main.style.setProperty('--timeline-h', `${fit.timeline}px`)
    if (hasTimeline() && fit.timeline === null) main.style.setProperty('--timeline-max', `${Math.max(min + (lanes.childElementCount ? ROW : 0), area.h * AUTO_SHARE)}px`) // one sound row always shows
    else main.style.removeProperty('--timeline-max')
    place()
  }
  let queued = false
  const queue = () => {
    if (queued) return
    queued = true
    requestAnimationFrame(() => ((queued = false), apply()))
  }

  const set = (s: Spec, size: number) => {
    const { min, max } = s.limits()
    saved[s.key] = Math.round(Math.min(Math.max(size, min), max))
    apply()
    write(saved)
  }

  for (const s of specs) {
    const el = $(s.id)
    let drag: { at: number; size: number; far?: boolean } | null = null
    const along = (e: PointerEvent) => (s.axis === 'x' ? e.clientX : e.clientY)
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return
      e.preventDefault() // no text selection while dragging
      el.setPointerCapture(e.pointerId) // kept over the Scene frame too
      drag = { at: along(e), size: sizeOf(s) }
      el.classList.add('held')
    })
    el.addEventListener('pointermove', (e) => {
      if (!drag) return
      const moved = along(e) - drag.at
      if ((drag.far ||= Math.abs(moved) >= NEAR)) set(s, drag.size + moved * s.grows)
    })
    el.addEventListener('lostpointercapture', () => {
      drag = null
      el.classList.remove('held')
    })
    el.addEventListener('dblclick', () => {
      delete saved[s.key]
      apply()
      write(saved)
    })
    el.addEventListener('keydown', (e) => {
      const [less, more] = s.axis === 'x' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown']
      if (e.key !== less && e.key !== more) return
      e.preventDefault()
      e.stopPropagation() // not the transport's Frame step
      set(s, sizeOf(s) + (e.key === more ? 1 : -1) * s.grows * (e.shiftKey ? BIG_STEP : STEP))
    })
  }

  const sizes = new ResizeObserver(queue)
  for (const el of [main, side, notes, timeline, lanes]) sizes.observe(el)
  const shown = new MutationObserver(queue)
  for (const el of [timeline, scroll]) shown.observe(el, { attributeFilter: ['hidden'] })
  apply()
}
