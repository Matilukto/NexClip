import type { Timeline } from '../viewer/project'
import type { createTransport } from '../viewer/transport'
import { frameAt, frameCount } from '../viewer/project-time'
import { follow, rubberband, rulerTicks, unrubberband, zoomAt, zoomed } from '../viewer/timeline'
import { peaks, soundSpan, wavePath, type Lane } from '../viewer/audio'
import type { wireNotes } from '../notes/notes-ui'
import { AUDIO_FILE_TYPE } from '../files/files-ui'
import { $ } from '../dom'
import { audioRows, deleteAudio, deleteScene, moveScene, splitAudio, splitScene, trimAudio, trimScene, type Edge } from './edits'
import { pieceFrames } from '../viewer/scene-layout'

// start, end in Project time; total: the whole Scene's length, once it opened.
export type Strip = { file: string; start: number; end: number; thumb?: string; error: boolean; total?: number }
/** The selected piece, by its index in project.json's list. */
export type Selection = { kind: 'scene' | 'audio'; index: number } | null
/** What the Timeline shows and edits: project.json's two lists as the page has them, and what may be done to them now. */
export type TimelineModel = {
  state(): Timeline
  edit(next: Timeline): void
  undo(): void
  redo(): void
  can(): { edit: boolean; undo: boolean; redo: boolean }
}
const MAC = navigator.platform.startsWith('Mac')
export const PLAYHEAD_HALF = 7 // px: half the playhead's widest part, its 12 px head, plus a pixel
export const WAVE_PER_SECOND = 50 // waveform buckets per second of audio: sharp enough at the Timeline's usual zooms

// The Timeline: one strip per Scene in Project time under a ruler and a lane of Note markers, one lane per Audio
// file under them. Click or drag anywhere seeks (while adding a Note, a drag also picks a span); zoom by the buttons,
// + / - or Ctrl + wheel. Playing or seeking from elsewhere scrolls it to keep the playhead in view.
// A click selects a piece, which the toolbar and its keys cut or delete. Dragging a Scene piece moves it in the order and
// dragging an edge of any piece trims it. Audio lanes also move by drag or arrow keys (a Frame a press); an audio file
// dragged from the Files panel lands at the drop's Frame. Dragging the ruler or empty space only seeks.
export function wireTimeline(fps: number, tr: ReturnType<typeof createTransport>, model: TimelineModel) {
  const listed = () => model.state().audio
  const editAudio = (audio: Timeline['audio']) => model.edit({ ...model.state(), audio })
  let selected: Selection = null
  const laneAt = (i: number) => lanes.querySelector<HTMLElement>(`.lane[data-i="${i}"]`)
  const [undoButton, redoButton, cutButton, deleteButton] = ['undo', 'redo', 'cut', 'delete'].map((id) => $(id) as HTMLButtonElement)
  const [scroll, track, ruler, noteLane, strips, lanes, playhead, dropAt] = ['tl-scroll', 'tl-track', 'ruler', 'note-lane', 'strips', 'lanes', 'playhead', 'drop-at'].map($)
  const pad = () => parseFloat(getComputedStyle(scroll).paddingLeft) // .tl-scroll pads both sides alike
  const MAX_PPS = 40 * frameCount(1, fps) // zoomed all the way in, a Frame is 40 px wide
  let pps: number | null = null // px per second; null fits the whole Project in view
  let duration = 0
  let list: Strip[] = []
  let waves: { lane: Lane; wave?: { d: string; n: number } }[] = []
  const waveOf = new WeakMap<AudioBuffer, { d: string; n: number }>()
  // A Timeline block's name, and a short Error badge (it must fit a narrow strip).
  const label = (el: HTMLElement, text: string, error: boolean) => {
    el.append(Object.assign(document.createElement('span'), { textContent: text }))
    if (error) el.append(Object.assign(document.createElement('span'), { className: 'badge', textContent: 'Error' }))
  }
  let now = 0
  let current = -1
  let settles: { i: number; file: string }[] = [] // lanes let go off their rest, springing back across relayouts
  // Lanes held by a drag (one per pointer), and whether a layout waits for the last to let go: a relayout would replace
  // a held block, and its pointer capture and drag with it (a save landing mid-drag, #130).
  let lanesHeld = 0
  let layoutPending = false
  // px per second and seconds the Timeline is drawn at: pointers, Notes and the playhead go by what shows, not a layout
  // to come.
  let drawn = 0
  let drawnLength = 0
  let notes: ReturnType<typeof wireNotes> | undefined
  const fit = () => (duration ? Math.max(0, scroll.clientWidth - 2 * pad()) / duration : 0)
  const k = () => drawn

  // Only layout() calls this.
  const drawTimeline = () => {
    const px = (drawn = pps ?? fit())
    drawnLength = duration
    track.style.width = `${duration * px}px`
    ruler.replaceChildren(
      ...rulerTicks(duration, px).map(({ t, label }) => {
        const tick = Object.assign(document.createElement('span'), { textContent: label })
        tick.style.left = `${t * px}px`
        if (t > 0 && (duration - t) * px < 24) tick.className = 'end' // centred, it would hang past the track's end
        return tick
      }),
    )
    strips.replaceChildren(
      ...list.map((s, i) => {
        const el = document.createElement('div')
        el.style.left = `${s.start * px + 2}px`
        el.style.width = `${Math.max(0, (s.end - s.start) * px - 4)}px`
        if (s.thumb) el.style.backgroundImage = `url("${s.thumb}")`
        if (i === current) el.setAttribute('aria-current', 'true')
        label(el, s.file, s.error)
        sceneControl(el, i)
        return el
      }),
    )
    layoutNotes()
    const held = lanes.contains(document.activeElement) // a relayout keeps the selected block's focus
    const items = waves.map(({ lane }) => {
      const span = lane.buffer && soundSpan(lane, lane.buffer.duration)
      // Starting at or after the video's end it is never heard; it spans its own row so it and its error stay visible.
      const late = lane.start >= duration
      // A bad file or piece runs to the end, so its error shows.
      return { file: lane.file, start: late ? 0 : lane.start, len: late ? Infinity : span?.len || duration - lane.start, span, late }
    })
    lanes.replaceChildren(
      ...audioRows(items).map((indexes) => {
        const row = document.createElement('div')
        for (const i of indexes) {
          const { lane, wave } = waves[i]
          const { span, late, start, len } = items[i]
          const el = row.appendChild(laneControl(lane, i))
          // A piece that starts past its file's end plays nothing; it says why.
          const text = lane.error ?? (span && !span.len ? `${lane.file}: starts at ${span.from}s, but the sound is only ${lane.buffer!.duration.toFixed(2)}s long` : lane.file)
          const length = late ? duration : len
          el.style.left = `${start * px}px`
          el.style.width = `${length * px}px`
          // The waveform shows the kept part: its slice of the buckets over the whole file.
          const perSecond = wave && lane.buffer ? wave.n / lane.buffer.duration : 0
          if (wave && span?.len && !late)
            el.innerHTML = `<svg viewBox="${span.from * perSecond} -1 ${span.len * perSecond} 2" width="${length * px}" preserveAspectRatio="none" aria-hidden="true"><path d="${wave.d}" /></svg>`
          label(el, late ? `${text} · starts at ${lane.start}s, after the video ends` : text, !!lane.error)
        }
        return row
      }),
    )
    mark()
    if (held && selected?.kind === 'audio') laneAt(selected.index)?.focus({ preventScroll: true })
    playhead.style.left = `${Math.min(now, duration) * px}px`
  }
  // Moves an Audio lane's block by px; 0 takes it back to its start.
  const shift = (el: HTMLElement, px: number) => (el.style.translate = px ? `${px}px` : '')
  // Lays the Timeline out anew. A lane let go off its rest (`settles`) starts its new row where the old one shows,
  // mid-spring included, and springs back from there: its own edit lays the Timeline out more than once.
  const layout = () => {
    if (lanesHeld) return void (layoutPending = true)
    const shown = settles.map(({ i, file }) => {
      const old = laneAt(i)
      return old?.getAttribute('aria-label') === `${file} start` ? old.getBoundingClientRect().left : undefined
    })
    drawTimeline()
    settles = settles.filter((s, n) => {
      const el = waves[s.i]?.lane.file === s.file ? laneAt(s.i) : null
      const back = shown[n] === undefined || !el ? 0 : shown[n]! - el.getBoundingClientRect().left
      if (Math.abs(back) < 0.5) return false // settled, or laid out without it
      el!.classList.add('held')
      shift(el!, back)
      el!.getBoundingClientRect() // the spring's start is laid out before it is let go
      el!.classList.remove('held')
      shift(el!, 0)
      springsOut(el!, s)
      return true
    })
  }
  // Springs lane i back across relayouts from where it shows (replacing any spring it had).
  const settleLane = (i: number, file: string) => {
    const s = { i, file }
    settles = [...settles.filter((x) => x.i !== i), s]
    return s
  }
  // Its spring done (the block's move, not a press's scale), a later edit moves the lane in one step.
  const springsOut = (el: HTMLElement, s: { i: number; file: string }) => {
    el.ontransitionend = (e) => void (e.propertyName === 'translate' && (settles = settles.filter((x) => x !== s)))
  }
  // A lane acts on its index only while the list still has its file there: a re-read may change the list before the
  // lanes are laid out anew.
  const moveLane = (i: number, file: string, start: number) => {
    settles = settles.filter((s) => s.i !== i) // a key press moves in one step
    start = Math.max(0, start)
    const a = listed()[i]
    if (a?.file === file && a.start !== start) editAudio(listed().map((a, j) => (j === i ? { ...a, start } : a)))
  }
  // Lane i's start in the list, a save while it was held included; else the start its block was laid out at.
  const listedStart = (i: number, lane: Lane) => {
    const a = listed()[i]
    return a?.file === lane.file ? a.start : lane.start
  }
  // The edge of a block the pointer is on: within 8 px, or a third of a narrow block.
  const edgeAt = (el: HTMLElement, x: number): Edge | null => {
    const r = el.getBoundingClientRect()
    const zone = Math.min(8, r.width / 3)
    return x - r.left <= zone ? 'from' : r.right - x <= zone ? 'to' : null
  }
  const hover = (el: HTMLElement, x: number, trims: boolean) => (el.style.cursor = trims && edgeAt(el, x) ? 'ew-resize' : '')
  /**
   * A press on a block that drags it: the block is held (no relayout replaces it) until the pointer lets go. Under NEAR
   * px it is a click, which seeks. `move` previews dx px; `drop` writes it and says whether it wrote, else the block goes
   * back to how it was laid out (`reset`).
   */
  const gesture = (el: HTMLElement, e: PointerEvent, drag: { move(dx: number, x: number): void; drop(dx: number, x: number): boolean; reset(): void }) => {
    const { pointerId, clientX: from } = e
    let far = false
    let wrote = false
    lanesHeld++
    const on = new AbortController()
    const listen = <T extends keyof HTMLElementEventMap>(type: T, act: (e: HTMLElementEventMap[T] & PointerEvent) => void) =>
      el.addEventListener(type, ((e: HTMLElementEventMap[T] & PointerEvent) => e.pointerId === pointerId && act(e)) as EventListener, { signal: on.signal })
    listen('pointermove', (e) => {
      if (!(far ||= Math.abs(e.clientX - from) >= NEAR) || !k()) return
      el.classList.add('held')
      drag.move(e.clientX - from, e.clientX)
    })
    listen('pointerup', (e) => {
      if (!far) return seekAt(e.clientX)
      // The edit lays the block out anew; a layout held back by the drag would show it where it was first.
      if (k() && (wrote = drag.drop(e.clientX - from, e.clientX))) layoutPending = false
    })
    listen('lostpointercapture', () => {
      on.abort()
      el.classList.remove('held')
      if (!wrote) drag.reset()
      if (--lanesHeld || !layoutPending) return
      layoutPending = false
      layout()
    })
    el.setPointerCapture(pointerId)
  }
  // A trim drag of one edge: preview(px) shows the block with that edge moved; write(px) saves it, when it changes anything.
  const framesIn = (px: number) => frameAt(px / k() + 0.5 / fps, fps) // the nearest whole Frames in a drag of px
  // One Scene piece's block: drag it to a new place in the order, or an edge to trim it. An edit lands only on the piece
  // the drag began on: a save mid-drag may have changed the list.
  const sceneControl = (el: HTMLElement, i: number) => {
    el.title = 'Drag to move, drag an edge to trim'
    const trims = () => {
      const s = list[i]
      return !!s && !s.error && s.total !== undefined
    }
    el.addEventListener('pointermove', (e) => el.classList.contains('held') || hover(el, e.clientX, trims()))
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || notes?.picksSpan()) return // in Note mode the track picks a span
      e.stopPropagation() // the track would scrub
      select({ kind: 'scene', index: i })
      const was = model.state().scenes[i]
      const edge = edgeAt(el, e.clientX)
      const strip = list[i]
      const { left, width } = el.style
      const reset = () => {
        Object.assign(el.style, { left, width, translate: '' })
        dropAt.hidden = true
      }
      const same = () => model.can().edit && !!was && JSON.stringify(model.state().scenes[i]) === JSON.stringify(was)
      const write = (scenes: Timeline['scenes']) => {
        if (JSON.stringify(scenes) === JSON.stringify(model.state().scenes)) return false
        model.edit({ ...model.state(), scenes })
        return true
      }
      if (edge) {
        // A broken Scene's edges do nothing.
        const trimmed = (dx: number) => {
          const { first, count } = pieceFrames(was, strip.total!, fps)
          return trimScene(model.state().scenes, i, edge, (edge === 'from' ? first : first + count) + framesIn(dx), strip.total!, fps)
        }
        const ok = () => trims() && same()
        return gesture(el, e, {
          move(dx) {
            if (!ok()) return
            const before = pieceFrames(was, strip.total!, fps)
            const after = pieceFrames(trimmed(dx)[i], strip.total!, fps)
            const start = strip.start + (after.first - before.first) / fps
            el.style.left = `${start * k() + 2}px`
            el.style.width = `${Math.max(0, (after.count / fps) * k() - 4)}px`
          },
          drop(dx) {
            dropAt.hidden = true
            return ok() && write(trimmed(dx))
          },
          reset,
        })
      }
      // Where the dragged piece would go: past every other piece whose middle is left of the pointer.
      const others = list.filter((_, j) => j !== i)
      const placeAt = (x: number) => {
        const t = (x - track.getBoundingClientRect().left) / k()
        return others.filter((s) => (s.start + s.end) / 2 < t).length
      }
      gesture(el, e, {
        move(dx, x) {
          if (!same()) return
          el.style.translate = `${dx}px`
          const to = placeAt(x)
          // The line sits where the piece would land: the start of the piece now at that place, or the video's end.
          const at = to === i ? strip.start : to < i ? others[to].start : (others[to - 1]?.end ?? 0)
          dropAt.hidden = false
          dropAt.style.left = `${at * k()}px`
        },
        drop(_, x) {
          dropAt.hidden = true
          return same() && write(moveScene(model.state().scenes, i, placeAt(x)))
        },
        reset,
      })
    })
  }
  // Trims one edge of sound i by dragging it; false when this block cannot be trimmed (a bad or late file).
  const trimLane = (el: HTMLElement, e: PointerEvent, i: number, lane: Lane, edge: Edge) => {
    const was = listed()[i]
    const length = lane.buffer?.duration
    if (!length || !was || lane.start >= duration || !model.can().edit || !soundSpan(was, length).len) return false
    const { left, width } = el.style
    const wave = el.querySelector('svg')
    const time = edge === 'from' ? was.start : was.start + soundSpan(was, length).len
    const trimmed = (dx: number) => trimAudio(listed(), i, edge, time + framesIn(dx) / fps, length, fps)
    const same = () => JSON.stringify(listed()[i]) === JSON.stringify(was)
    el.focus({ preventScroll: true })
    gesture(el, e, {
      move(dx) {
        if (!same()) return
        const next = trimmed(dx)[i]
        const moved = (next.start - was.start) * k()
        el.style.left = `${next.start * k()}px`
        el.style.width = `${soundSpan(next, length).len * k()}px`
        if (wave) wave.style.left = `${-moved}px` // the waveform stays where it is heard
      },
      drop(dx) {
        if (!model.can().edit || !same()) return false
        const audio = trimmed(dx)
        if (JSON.stringify(audio) === JSON.stringify(listed())) return false
        editAudio(audio)
        return true
      },
      reset() {
        Object.assign(el.style, { left, width })
        if (wave) wave.style.left = ''
      },
    })
    return true
  }
  // One Audio file's block: a slider over its start, in Frames. Dragging previews by transform and writes on release.
  const laneControl = (lane: Lane, i: number) => {
    const el = Object.assign(document.createElement('div'), { className: 'lane', tabIndex: 0, title: 'Drag or arrow keys to move, Delete to remove' })
    el.dataset.i = String(i)
    el.setAttribute('role', 'slider')
    el.setAttribute('aria-label', `${lane.file} start`)
    el.setAttribute('aria-valuemin', '0')
    el.setAttribute('aria-valuenow', String(lane.start))
    el.setAttribute('aria-valuetext', `${lane.start.toFixed(2)}s`)
    el.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight Delete')
    // over: px the block shows past the Timeline's start (rubber-band), which it springs back from on release. far: it
    // went NEAR px or more, so it is a drag, not a click.
    let drag: { x: number; to: number; over: number; far: boolean } | null = null
    // The one pointer dragging this block (counted in lanesHeld): another on it, or a capture on a child (a pen's other
    // button) bubbling here, is ignored.
    let heldBy: number | null = null
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || notes?.picksSpan()) return // in Note mode the track picks a span
      e.stopPropagation() // the track would seek
      if (heldBy !== null) return
      select({ kind: 'audio', index: i })
      const edge = edgeAt(el, e.clientX)
      if (edge && trimLane(el, e, i, lane, edge)) return
      el.setPointerCapture(e.pointerId)
      heldBy = e.pointerId
      lanesHeld++
      el.focus({ preventScroll: true })
      // Where the block shows, mid-spring included: held (app.css) stops it there, and the drag carries on from it.
      const live = el.getBoundingClientRect().left - (el.parentElement!.getBoundingClientRect().left + el.offsetLeft)
      el.classList.add('held')
      shift(el, live)
      const shown = lane.start * k() + live // px the block's start shows at
      drag = { x: e.clientX - ((shown < 0 ? unrubberband(shown, pad()) : shown) - lane.start * k()), to: lane.start, over: 0, far: false }
    })
    el.addEventListener('pointermove', (e) => {
      if (heldBy === null && !el.classList.contains('held')) hover(el, e.clientX, !!lane.buffer && lane.start < duration)
      if (!drag || e.pointerId !== heldBy || !k()) return
      const dx = e.clientX - drag.x
      const px = lane.start * k() + dx // where the block's start would be
      // A click (under NEAR px) moves nothing, so a start Claude set between Frames is not snapped by it.
      drag.to = Math.abs(dx) < NEAR ? lane.start : Math.max(0, frameAt(px / k(), fps) / fps)
      drag.over = Math.abs(dx) >= NEAR && px < 0 ? rubberband(px, pad()) : 0
      drag.far ||= Math.abs(dx) >= NEAR
      shift(el, (drag.to - lane.start) * k() + drag.over)
    })
    el.addEventListener('pointerup', (e) => {
      if (drag && e.pointerId === heldBy && !drag.far) seekAt(e.clientX) // a click moves the playhead there
      // Nothing to write (a click, or let go where the list has it): it springs back below.
      if (!drag || e.pointerId !== heldBy || !drag.far || drag.to === listedStart(i, lane)) return
      moveLane(i, lane.file, drag.to)
      if (listedStart(i, lane) !== drag.to || listed()[i]?.file !== lane.file) return // refused: it springs back below
      // Moved: this block holds where it shows until its own edit lays the lanes out anew (after saveAudio's await,
      // with whatever came meanwhile: loadLanes never rejects), and past the start the new block springs back from
      // there. A layout held back by the drag is dropped: run now, it would jump the block back to its old start.
      if (drag.over) settleLane(i, lane.file) // moveLane dropped any spring it had
      drag = null
      layoutPending = false
    })
    el.addEventListener('lostpointercapture', (e) => {
      if (e.pointerId !== heldBy) return
      heldBy = null
      el.classList.remove('held')
      // Off its rest (refused, rubber-banded, let go where it is): a layout during its spring starts the new block where
      // it shows. Settled with no layout, the spring is done.
      if (drag && Math.abs(el.getBoundingClientRect().left - (el.parentElement!.getBoundingClientRect().left + el.offsetLeft)) >= 0.5) {
        springsOut(el, settleLane(i, lane.file))
      }
      if (drag) shift(el, 0) // springs back from where it shows
      drag = null
      if (--lanesHeld || !layoutPending) return
      layoutPending = false
      layout()
    })
    // Reached by keyboard, a row below the fold scrolls into view; a press holds the block where it is.
    el.addEventListener('focus', () => {
      select({ kind: 'audio', index: i }) // so Delete and S act on the block the keyboard is on
      if (el.matches(':focus-visible')) el.scrollIntoView({ block: 'nearest' })
    })
    el.addEventListener('keydown', (e) => {
      // The list's start, not this block's: a held key presses again before the lanes are laid out anew.
      const start = listed()[i]?.start ?? lane.start
      // The Frame before or after the start (a start between Frames goes to the nearest one that way).
      if (e.key === 'ArrowLeft') moveLane(i, lane.file, (frameCount(start, fps) - 1) / fps)
      else if (e.key === 'ArrowRight') moveLane(i, lane.file, (frameAt(start, fps) + 1) / fps)
      else return
      e.preventDefault()
      e.stopPropagation() // not the transport's Frame step
    })
    return el
  }
  // A marker per Note at its time, a bar across a span; clicking one jumps to its Note.
  const layoutNotes = () => {
    const px = k()
    noteLane.replaceChildren(
      ...(notes?.markers() ?? []).map(({ n, done, start, end, draft }) => {
        const [a, b] = [start, end ?? start].map((t) => Math.min(t, drawnLength) * px) // a Note past the end waits at it
        const el = Object.assign(document.createElement('button'), { className: end === undefined ? 'marker' : 'span', textContent: String(n) })
        el.classList.toggle('done', done)
        el.classList.toggle('draft', !!draft)
        el.style.left = `${a}px`
        if (end !== undefined) el.style.width = `${b - a}px`
        el.setAttribute('aria-label', `Note ${n}${end === undefined ? '' : ', span'}${done ? ', done' : ''}`)
        el.addEventListener('pointerdown', (e) => e.stopPropagation()) // the track would seek to the click, not the Note
        el.addEventListener('click', () => (tr.pause(), tr.seek(start)))
        return el
      }),
    )
  }
  const zoom = (by: number | null, at?: number) => {
    // Dropped, like a seek: the pointer belongs to the drag, and the scroll needs a layout that waits for it.
    if (lanesHeld) return
    const [from, left] = [k(), scroll.scrollLeft] // read before the relayout clamps the scroll
    pps = by === null ? null : zoomed(pps, by, fit(), MAX_PPS)
    settles = [] // the lanes move to the new zoom in one step
    layout()
    const x = at === undefined ? undefined : at - scroll.getBoundingClientRect().left
    // Under the pointer the time stays put; else the playhead goes to the middle.
    scroll.scrollLeft = x === undefined || !from ? now * k() + pad() - scroll.clientWidth / 2 : zoomAt(x, left, from, k(), pad())
  }
  const refit = () => {
    if (pps !== null && pps <= fit()) pps = null // the view outgrew this zoom: fit, so the track still fills it
    layout()
  }
  let dragX: number | null = null // cursor x while dragging on the Timeline, else null
  // While adding a Note: the Frame and screen x a drag started at, and whether it has moved NEAR px (else a click).
  let span: { from: number; x: number; far: boolean } | null = null
  const NEAR = 4
  const seekAt = (x: number) => {
    if (!k()) return // no length or no room: every x would be time 0 / 0
    const r = scroll.getBoundingClientRect()
    x = Math.min(Math.max(x, r.left), r.right) // past an edge, the playhead waits at that edge while the view scrolls
    tr.pause()
    tr.seek(frameAt((x - track.getBoundingClientRect().left) / k(), fps) / fps) // seek lands on a Frame
  }

  track.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return
    const target = e.target as Element
    const strip = target.closest('#strips > div')
    const lane = target.closest<HTMLElement>('.lane')
    if (strip) select({ kind: 'scene', index: [...strips.children].indexOf(strip) })
    else if (lane) select({ kind: 'audio', index: Number(lane.dataset.i) })
    else if (target.closest('#strips, #lanes')) select(null)
    track.setPointerCapture(e.pointerId)
    track.classList.add('held') // held (app.css): the playhead is at the pointer at once, mid-settle too
    dragX = e.clientX
    seekAt(e.clientX)
    if (notes?.picksSpan()) span = { from: tr.frame, x: e.clientX, far: false }
  })
  track.addEventListener('pointerup', () => {
    if (span?.far) notes?.spanDone(span.from, tr.frame)
    else if (span) notes?.spanCancel() // a click only seeks
    span = null
  })
  track.addEventListener('lostpointercapture', () => {
    if (span) notes?.spanCancel() // taken back by the OS before pointerup
    dragX = span = null
    track.classList.remove('held')
    playhead.style.translate = '' // springs back to the end it was pulled past
  })
  track.addEventListener('pointermove', (e) => {
    if (dragX === null) return
    // Past an edge, moving further out scrolls by as much as the cursor moved, so off-screen time is reachable.
    const r = scroll.getBoundingClientRect()
    const dx = e.clientX - dragX
    dragX = e.clientX
    if (e.clientX > r.right) scroll.scrollLeft += Math.max(0, Math.min(dx, e.clientX - r.right)) // only the part past the edge
    else if (e.clientX < r.left) scroll.scrollLeft += Math.min(0, Math.max(dx, e.clientX - r.left))
    seekAt(e.clientX)
    // Past an end of the Timeline that is in view, the playhead (waiting at the first or last Frame) follows a little,
    // held back the further it goes. Its line and head stay inside the view's padding, so it never widens what the view
    // scrolls.
    const t = track.getBoundingClientRect()
    const past = (e.clientX > t.right && t.right <= r.right) || (e.clientX < t.left && t.left >= r.left)
    const rest = t.left + tr.time * k()
    // Room up to the padding's far edge, or the view's edge when less of the padding is in view.
    const room = (e.clientX > t.right ? Math.min(t.right + pad(), r.right) - rest : rest - Math.max(t.left - pad(), r.left)) - PLAYHEAD_HALF
    playhead.style.translate = past ? `${rubberband(e.clientX - rest, Math.max(0, room))}px` : ''
    if (span && (span.far ||= Math.abs(e.clientX - span.x) >= NEAR)) notes?.spanDraft(span.from, tr.frame)
  })
  scroll.addEventListener('scroll', () => playhead.style.setProperty('--scrolled', `${scroll.scrollTop}px`))
  $('zoom-in').addEventListener('click', () => zoom(2))
  $('zoom-out').addEventListener('click', () => zoom(0.5))
  $('zoom-fit').addEventListener('click', () => zoom(null))
  // An audio file from the Files panel over the Timeline: an amber line marks the Frame it would start at.
  const timeline = scroll.parentElement!
  const dropTime = (x: number) => Math.min(Math.max(0, frameAt((x - track.getBoundingClientRect().left) / k(), fps) / fps), tr.end)
  const endDrop = () => ((dropAt.hidden = true), timeline.classList.remove('dropping'))
  scroll.addEventListener('dragover', (e) => {
    if (!e.dataTransfer?.types.includes(AUDIO_FILE_TYPE) || !k()) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    dropAt.hidden = false
    dropAt.style.left = `${dropTime(e.clientX) * k()}px`
    timeline.classList.add('dropping')
  })
  scroll.addEventListener('dragleave', (e) => !scroll.contains(e.relatedTarget as Node | null) && endDrop())
  document.addEventListener('dragend', endDrop) // dropped elsewhere, or Esc
  scroll.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.getData(AUDIO_FILE_TYPE)
    endDrop()
    if (!file || !k()) return
    e.preventDefault()
    e.stopPropagation() // not a drop of files from disk
    editAudio([...listed(), { file, start: dropTime(e.clientX), volume: 1 }])
  })
  scroll.addEventListener(
    'wheel',
    (e) => {
      if (!e.ctrlKey) return
      e.preventDefault() // stops the page zoom
      zoom(2 ** (-e.deltaY / 100), e.clientX) // a wheel notch (100) doubles or halves; a trackpad pinch's small steps zoom smoothly
    },
    { passive: false },
  )
  window.addEventListener('keydown', (e) => {
    const by = { Equal: 2, NumpadAdd: 2, Minus: 0.5, NumpadSubtract: 0.5 }[e.code]
    // Ctrl + / - stays the window's own zoom; typing in a text field never zooms.
    const typing = e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type !== 'range')
    if (by && !e.ctrlKey && !e.metaKey && !e.altKey && !typing) zoom(by)
  })
  new ResizeObserver(refit).observe(scroll)

  // Marks the selected block; the buttons follow it.
  function mark() {
    const el = !selected ? null : selected.kind === 'scene' ? strips.children[selected.index] : laneAt(selected.index)
    for (const was of track.querySelectorAll('[aria-selected]')) if (was !== el) was.removeAttribute('aria-selected')
    el?.setAttribute('aria-selected', 'true')
    update()
  }
  function select(next: Selection) {
    selected = next
    mark()
  }
  /** The lists with the selected piece cut at the playhead, or null when it cannot be cut there. */
  function cutAt(): Timeline | null {
    if (!selected) return null
    const { kind, index: i } = selected
    const now = model.state()
    if (kind === 'scene') {
      const strip = list[i] // as drawn, so it must still be the list's piece
      if (!strip || strip.error || strip.total === undefined || now.scenes[i]?.file !== strip.file) return null
      const scenes = splitScene(now.scenes, i, tr.frame - frameAt(strip.start, fps), strip.total, fps)
      return scenes && { ...now, scenes }
    }
    const lane = waves[i]?.lane
    if (!lane?.buffer || now.audio[i]?.file !== lane.file) return null
    const audio = splitAudio(now.audio, i, tr.time, lane.buffer.duration, fps)
    return audio && { ...now, audio }
  }
  /** The lists without the selected piece, or null when there is none or it must stay. */
  function removed(): Timeline | null {
    if (!selected) return null
    const { kind, index: i } = selected
    const now = model.state()
    if (kind === 'audio') return now.audio[i] ? { ...now, audio: deleteAudio(now.audio, i) } : null
    const scenes = now.scenes[i] ? deleteScene(now.scenes, i) : null
    return scenes && { ...now, scenes }
  }
  function update() {
    const can = model.can()
    undoButton.disabled = !can.undo
    redoButton.disabled = !can.redo
    cutButton.disabled = !can.edit || !cutAt()
    deleteButton.disabled = !can.edit || !removed()
  }
  const cut = () => {
    const next = model.can().edit ? cutAt() : null
    if (!next) return
    const { kind, index } = selected!
    selected = { kind, index: index + 1 } // the part the playhead is on
    model.edit(next)
    mark()
  }
  const remove = () => {
    const next = model.can().edit ? removed() : null
    if (!next) return
    selected = null
    model.edit(next)
    mark()
  }
  const undo = () => model.can().undo && ((selected = null), model.undo(), mark())
  const redo = () => model.can().redo && ((selected = null), model.redo(), mark())
  for (const [button, act, name, key] of [
    [undoButton, undo, 'Undo', MAC ? '⌘Z' : 'Ctrl+Z'],
    [redoButton, redo, 'Redo', MAC ? '⌘⇧Z' : 'Ctrl+Y'],
    [cutButton, cut, 'Cut', 'S'],
    [deleteButton, remove, 'Delete', 'Del'],
  ] as const) {
    button.title = `${name} (${key})`
    button.addEventListener('click', () => void act())
  }
  window.addEventListener('keydown', (e) => {
    // Typing keeps its own keys, text undo included; an open dialog has the keyboard.
    const typing = e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type !== 'range')
    if (typing || e.altKey || document.querySelector('dialog[open]')) return
    const key = e.key.toLowerCase()
    if (key === 'escape') return select(null)
    let act: (() => unknown) | undefined
    if (MAC ? e.metaKey : e.ctrlKey) act = key === 'z' ? (e.shiftKey ? redo : undo) : key === 'y' && !e.shiftKey ? redo : undefined
    else if (e.ctrlKey || e.metaKey) return
    // In another panel the user is not working on the Timeline: S and Delete there must not change the video.
    else if ((e.target as Element).closest?.('.notes, #files, #note-pop')) return
    else if (key === 's') act = e.repeat ? undefined : cut
    else if (key === 'delete' || (MAC && key === 'backspace')) act = remove
    if (!act) return
    e.preventDefault() // not the window menu's undo, which would undo text elsewhere
    act()
  })

  return {
    layoutNotes,
    /** What may be edited changed: the buttons follow. */
    refresh: update,
    /** The lists changed under the page: nothing stays selected. */
    deselect: () => select(null),
    /** The Notes whose markers the lane shows and whose drags pick spans. */
    showNotes(n: ReturnType<typeof wireNotes>) {
      notes = n
      layoutNotes()
    },
    /** New Scene lengths or thumbnails, after a reload. */
    scenes(next: Strip[], total: number) {
      ;[list, duration] = [next, total]
      refit()
    },
    /** New Audio files, decoded or failed. The waveform is worked out here once, not on every zoom. */
    lanes(next: Lane[]) {
      waves = next.map((lane) => {
        const { buffer } = lane
        if (!buffer) return { lane }
        // One pass over the samples per decode (a 3 min stereo file is ~16M samples, tens of ms), not per zoom or edit.
        let wave = waveOf.get(buffer)
        if (!wave) {
          const p = peaks(Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c)), Math.ceil(buffer.duration * WAVE_PER_SECOND))
          waveOf.set(buffer, (wave = { d: wavePath(p), n: p.length }))
        }
        return { lane, wave }
      })
      layout()
    },
    /** Project time t is on screen, in Scene `scene`. */
    at(t: number, scene: number) {
      const moved = t !== now // a redraw at the same time (after a save or an Export) leaves the user's scroll alone
      now = t
      const x = Math.min(t, drawnLength) * k()
      playhead.style.left = `${x}px`
      if (scene !== current) {
        strips.children[current]?.removeAttribute('aria-current')
        strips.children[scene]?.setAttribute('aria-current', 'true')
        current = scene
      }
      // Any move but a drag on the Timeline itself (the cursor holds the playhead there) brings the playhead into view.
      if (moved && dragX === null) scroll.scrollLeft = follow(x + pad(), scroll.scrollLeft, scroll.clientWidth)
      update() // Cut follows the playhead
    },
  }
}
