import { parseProject, type Project, type ScenePiece, type Size, type Timeline } from './viewer/project'
import { openScene, type SceneWindow } from './viewer/scene'
import { createTransport } from './viewer/transport'
import { frameAt, frameCount } from './viewer/project-time'
import { pieceFrames, sceneLayout } from './viewer/scene-layout'
import { wireTimeline } from './timeline/timeline-ui'
import { createHistory } from './timeline/history'
import { applyLanes, createAudio, loadLanes, type Lane } from './viewer/audio'
import { canEncodeVideo, exportVideo } from './export/export-video'
import { DEFAULT_RESOLUTION, exportResolutions, type ExportResolution } from './export/resolution'
import { wireNotes } from './notes/notes-ui'
import { wireFiles } from './files/files-ui'
import { fileKind } from './files/kind'
import { nexclip, type Instructions } from './bridge'
import { $, errorText, toast } from './dom'
import { connectPrompt, fixPrompt } from './agent/connect-prompt'
import { wireAgentStatus } from './agent/status-ui'
import { wireSettings } from './settings/settings-ui'
import { fillIcons, icon } from './icons'
import { wireSetup } from './setup/setup-ui'
import { ffmpegDetail } from './setup/setup'
import { openVideo } from './video/nc-video'
import { wireDividers } from './layout/dividers'

fillIcons()
wireDividers($('main'))
Object.assign(window, { nexclipVideo: openVideo }) // what a Scene's /nc-video.js calls (ADR 0007)
const stage = $('stage')
const view = $('view')
const sceneList = $('scene-list')
// The list's one highlight (app.css #scene-list::before) slides to the current row, so it survives the list's rebuild.
const placeHighlight = () => {
  const row = sceneList.querySelector('[aria-current]')?.parentElement
  if (!row) return
  sceneList.style.setProperty('--current-y', `${row.offsetTop}px`)
  sceneList.style.setProperty('--current-h', `${row.offsetHeight}px`)
}
// A row that changes size after (a thumbnail landing, fonts, zoom) moves the rows under it: renderSceneList observes each.
const rowSizes = new ResizeObserver(placeHighlight)

// An overlay, so the Scene frame survives and a later save can still reload it.
function showError(message: string, label = 'Scene error') {
  stage.querySelector('.error')?.remove()
  stage.insertAdjacentHTML('beforeend', '<div class="error"><span class="eyebrow"></span><p></p></div>')
  stage.querySelector('.error .eyebrow')!.textContent = label
  stage.querySelector('.error p')!.textContent = message
}

// Fit the Scene's Design size into the viewer without changing its aspect ratio.
function fit(size: Size, frame: HTMLIFrameElement) {
  const border = 3 // .window frame, 1.5px each side
  // Title bar and transport bar: the window fills its cell (#66), so its own height says nothing about the stage's room.
  // Every other child of the window counts: an overlay added there must go inside the stage or #view instead.
  const chrome = [...stage.parentElement!.children].reduce((h, el) => (el === stage ? h : h + (el as HTMLElement).offsetHeight), border)
  const k = Math.max(0, Math.min((view.clientWidth - border) / size.w, (view.clientHeight - chrome) / size.h))
  stage.style.width = `${size.w * k}px`
  stage.style.height = `${size.h * k}px`
  frame.style.transform = `scale(${k})`
}


// The frameless window's own buttons (the header is the title bar).
$('win-min').onclick = () => void nexclip.window.minimize()
$('win-max').onclick = () => void nexclip.window.toggleMaximize()
$('win-close').onclick = () => void nexclip.window.close()
nexclip.window.onMaximized((maximized) => {
  const label = maximized ? 'Restore' : 'Maximise'
  $('win-max').classList.toggle('restore', maximized)
  $('win-max').setAttribute('aria-label', label)
  $('win-max').title = label
})

const folderName = (dir: string) => dir.split(/[\\/]/).filter(Boolean).pop() ?? dir

const SET_UP = 'set-up'
// What the Connect prompt asks Claude to do; follows project.json breaking and being fixed under an open Project.
let projectState: Parameters<typeof connectPrompt>[0]['state'] = 'error'
const PROJECT_TMP = /^project\.json\..*\.tmp$/ // temp files of a project.json write, before its rename
// Writing or fixing project.json opens the Project. shortcut: a fresh page, as no Scene is open yet to keep.
const reopenOn = (file: string) => file === 'project.json' && (location.reload(), true)

/**
 * The open Project, null when none is open, or SET_UP when its folder has no project.json yet. Throws a message naming
 * what is wrong with project.json.
 */
async function readProject(current: string | null) {
  if (!current) return null
  showName(folderName(current)) // until project.json gives a name, or fails to
  const res = await fetch('/project/project.json', { cache: 'no-store' })
  if (res.status === 404) return SET_UP
  if (!res.ok) throw new Error(`project.json could not be read (${res.status})`)
  let json: unknown
  try {
    json = await res.json()
  } catch (e) {
    throw new Error(`project.json is not valid JSON (${errorText(e)})`)
  }
  const project = parseProject(json)
  return { ...project, name: project.name ?? folderName(current) }
}

function showName(name: string, detail = '') {
  document.title = `${name} - NexClip`
  $('project').replaceChildren(name, Object.assign(document.createElement('span'), { textContent: detail })) // the detail dimmed
}

type Slot = { file: string; frame: HTMLIFrameElement; total?: number; error?: string; thumb?: string } // total: unknown until it first opens

// A small copy of the Scene canvas as it is now, longest side 192 px (sharp at 2x in the 96 px list slot).
function thumbOf(c: HTMLCanvasElement) {
  const k = 192 / Math.max(c.width, c.height)
  const t = Object.assign(document.createElement('canvas'), { width: Math.round(c.width * k), height: Math.round(c.height * k) })
  t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height)
  return t.toDataURL()
}
const projectUrl = (file: string) => `/project/${file.split('/').map(encodeURIComponent).join('/')}`

/** session and instructions: the paths the fix prompt names. */
async function openProject(dir: string, opened: Project & { name: string }, session: string, instructions: Instructions) {
  let project = opened
  let projectError: string | undefined // project.json broke after opening; the last good Scene order keeps playing
  // shortcut: every Scene page stays loaded, so the next one is always preloaded; keep only current + next if long Projects use too much memory.
  const slots = new Map<string, Slot>()
  let layout = sceneLayout([], project.fps)
  let shown: Slot | undefined // the Scene page on screen
  let draws = 0 // bumped per draw, so a slow async draw never shows its page over a later one
  const win = (slot: Slot) => slot.frame.contentWindow as unknown as SceneWindow
  // The Scene's output canvas (ADR 0001), as the DOM element, so it can be drawn from. null when the page has none.
  const canvasOf = (slot: Slot) => win(slot).document.getElementById('c') as unknown as HTMLCanvasElement | null
  const slotAt = (t: number) => {
    const at = layout.locate(t)
    return { ...at, slot: slots.get(at.file)! }
  }
  // The slots are the adapter: they feed each Scene's length or error into the layout, one entry per piece of it.
  const retime = () => (layout = sceneLayout(project.scenes.map((p) => ({ ...p, total: slots.get(p.file)!.total, error: slots.get(p.file)!.error })), project.fps))
  const sceneFiles = () => [...new Set(project.scenes.map((p) => p.file))] // one page per file, however many pieces
  const show = (slot: Slot) => {
    shown?.frame.classList.remove('current')
    slot.frame.classList.add('current')
    shown = slot
  }

  /** Matches the Scene pages to project.json: drops removed Scenes, adds new ones. Returns the new ones. */
  const sync = () => {
    const files = sceneFiles()
    for (const [file, slot] of slots) if (!files.includes(file)) (slot.frame.remove(), slots.delete(file))
    if (shown && !slots.has(shown.file)) shown = undefined
    const fresh = files
      .filter((f) => !slots.has(f))
      .map((file) => {
        const frame = Object.assign(document.createElement('iframe'), { width: String(project.size.w), height: String(project.size.h) })
        frame.dataset.scene = file
        stage.prepend(frame) // under the error overlay
        fit(project.size, frame)
        const slot: Slot = { file, frame }
        slots.set(file, slot)
        return slot
      })
    retime()
    return fresh
  }

  // (Re)loads one Scene page and draws Scene time t. ?v= makes each save a fresh fetch. A failure stays with that Scene.
  const load = async (slot: Slot, t: number) => {
    try {
      const src = projectUrl(slot.file)
      const head = await fetch(src, { method: 'HEAD' })
      if (!head.ok) throw new Error(`Scene file ${slot.file} ${head.status === 404 ? 'not found in the Project' : 'could not be read'}`)
      const loaded = new Promise((r) => slot.frame.addEventListener('load', r, { once: true }))
      slot.frame.src = `${src}?v=${Date.now()}`
      await loaded
      // The canvas is the Scene's output (ADR 0001): show it alone at 0,0, as Export does, whatever the page's own CSS.
      slot.frame.contentDocument?.head.insertAdjacentHTML(
        'beforeend',
        '<style>html,body{margin:0!important;overflow:hidden!important}#c{display:block}</style>',
      )
      const w = win(slot)
      const total = (slot.total = (await openScene(w, project.size, t)).total)
      slot.error = undefined
    } catch (e) {
      slot.error = `${slot.file}: ${errorText(e)}`
      slot.thumb = undefined // the Scene list never shows a picture the Scene no longer draws
      return
    }
    // The thumbnail is the Scene's middle Frame, drawn by the Scene itself, then back to the Frame on screen. With a sync
    // renderAt all of it runs before the next paint (awaits are microtasks), so no flash and a WebGL buffer is still there.
    // shortcut: an async renderAt can flash the middle Frame on screen; capture off screen if a real Scene shows it.
    // A failed capture (tainted canvas) costs only the thumbnail: the Scene itself plays and exports.
    try {
      const w = win(slot)
      await w.renderAt!(slot.total! / 2)
      const canvas = canvasOf(slot)
      slot.thumb = canvas ? thumbOf(canvas) : undefined
      await w.renderAt!(Math.min(t, slot.total!))
    } catch {
      slot.thumb = undefined
    }
  }

  // Draws Project time t. At a cut the next Scene page shows only once it has drawn, so no blank Frame shows.
  const render = (t: number) => {
    const { slot, sceneTime, scene } = slotAt(t)
    tl.at(t, scene)
    const me = ++draws
    const item = sceneList.children[scene]?.firstElementChild
    if (item && !item.hasAttribute('aria-current')) {
      sceneList.querySelector('[aria-current]')?.removeAttribute('aria-current')
      item.setAttribute('aria-current', 'true')
      placeHighlight()
    }
    $('scene-name').textContent = slot.file
    notes.draw()
    const broken = layout.rows()[scene]?.error // the page's own error, or this piece's
    const problem = projectError ?? broken
    if (problem) showError(problem, projectError ? 'Project error' : 'Scene error')
    else stage.querySelector('.error')?.remove()
    if (broken) return show(slot)
    if (exporting) return // an Export may be drawing the viewer's own pages, so only the labels move
    const drawn = win(slot).renderAt?.(sceneTime)
    if (slot === shown) return drawn
    return Promise.resolve(drawn).then(() => me === draws && slot.frame.isConnected && show(slot))
  }

  showName(project.name, ` · ${project.fps} fps`)
  const listed = listResolutions(project) // a new Design size or fps reloads the page, so once per open
  $('transport').hidden = false
  $('note-tools').hidden = false
  $('timeline').hidden = false
  new ResizeObserver(() => slots.forEach((s) => fit(project.size, s.frame))).observe(view)
  const audio = createAudio(new AudioContext()) // one per page: switching Projects reloads the page
  const tr = wireTransport(project.fps, render, audio)
  // Undo and redo, until the Project is closed or reloaded, or someone else changes the lists.
  const history = createHistory<Timeline>()
  const timeline = (): Timeline => ({ scenes: project.scenes, audio: project.audio })
  const canEdit = () => !projectError && !opening && !viewerPaused
  const tl = wireTimeline(project.fps, tr, {
    state: timeline,
    edit: (next) => {
      if (!projectError) history.push(timeline()) // else saveTimeline only says why not
      void saveTimeline(next)
    },
    undo: () => {
      const back = history.undo(timeline())
      if (back) void saveTimeline(back)
    },
    redo: () => {
      const again = history.redo(timeline())
      if (again) void saveTimeline(again)
    },
    can: () => {
      const edit = canEdit()
      return { edit, undo: edit && history.canUndo, redo: edit && history.canRedo }
    },
  })
  // The lists changed under the page: undo must not take that change back.
  const forget = () => (history.clear(), tl.deselect())
  // A Note finds its Frame by Scene + Scene time, so it stays put when Claude re-orders the Scenes; a span by its start.
  const notes = wireNotes({
    size: project.size,
    fps: project.fps,
    here: (t = tr.time) => {
      const { slot, sceneTime } = slotAt(t)
      return { scene: slot.file, sceneTime, time: t, frame: frameAt(t, project.fps) }
    },
    canvas: () => {
      const { slot } = slotAt(tr.time)
      return slot.error ? null : canvasOf(slot)
    },
    layout: () => layout,
    frame: () => tr.frame,
    pause: () => tr.pause(),
    paused: () => viewerPaused,
    seek: (t) => (tr.pause(), tr.seek(t)),
    changed: tl.layoutNotes,
    copyPrompt: (open) => copyPrompt(fixPrompt({ project: dir, session, instructions: instructions.fix, open })),
  })
  tl.showNotes(notes)
  const mute = $('mute')
  mute.addEventListener('click', () => {
    const on = mute.getAttribute('aria-pressed') !== 'true'
    mute.setAttribute('aria-pressed', String(on))
    audio.mute(on)
  })
  // (Re)decodes every Audio file; keep: only files not decoded yet (a moved or removed lane, a project.json edit). A
  // later call wins, so two quick saves never land out of order; a keep call that overtakes a full one decodes in full,
  // so a sound file saved meanwhile is never played from its old buffer.
  let audioLoads = 0
  let decoded: Lane[] = []
  let fullPending = false
  const loadAudio = async (keep = false) => {
    keep &&= !fullPending
    if (!keep) fullPending = true
    const me = ++audioLoads
    const list = project.audio
    const have = new Map(keep ? decoded.map((l) => [l.file, l]) : [])
    // Each file once, however many pieces play it.
    const missing = new Map(list.filter((a) => !have.has(a.file)).map((a) => [a.file, a]))
    const fresh = await loadLanes(audio.context, [...missing.values()], projectUrl)
    if (me !== audioLoads) return
    if (!keep) fullPending = false
    for (const l of fresh) have.set(l.file, l)
    const lanes = (decoded = applyLanes(list, have))
    audio.setLanes(lanes)
    if (tr.playing) audio.play(tr.time) // decoded while playing: join in at the Frame on screen
    mute.hidden = !lanes.length
    tl.lanes(lanes)
  }
  const isAudio = (file: string) => project.audio.some((a) => a.file === file)
  void loadAudio()
  const files = wireFiles({
    dir,
    scenes: sceneFiles,
    audio: () => project.audio.map((a) => a.file),
    place: (file) => {
      if (!projectError) history.push(timeline())
      return saveTimeline({ scenes: project.scenes, audio: [...project.audio, { file, start: frameAt(tr.time, project.fps) / project.fps, volume: 1 }] })
    },
  })
  // The Timeline's edits: shown at once, then written to project.json by main, which merges them into the file on disk,
  // unless someone else changed the lists the edit started from. A re-read keeps the page's own lists when an edit was
  // being written or was made while it read: the disk it read may hold an older edit.
  let writes = 0
  let edits = 0
  const saveTimeline = async (next: Timeline) => {
    if (projectError) return files.say('project.json has an error. Fix it, save, then try again') // main would refuse it too
    const base = timeline()
    project = { ...project, ...next }
    // Other pieces: the Scene list, Notes and Timeline redraw at once, and only pages the video did not have open.
    if (next.scenes !== base.scenes) {
      const fresh = sync()
      const redrawn = reload(fresh)
      // A page still opening is in the reload queue, so an Export waits for it: else the video leaves that Scene out.
      if (fresh.length) queue = Promise.all([queue.catch(() => {}), redrawn]).then(() => {})
    }
    void loadAudio(true)
    void files.refresh()
    edits++
    writes++
    try {
      if (await nexclip.project.setTimeline(base, next)) queueSave('project.json') // changed on disk meanwhile: take it whole
    } catch (e) {
      files.say(errorText(e))
      forget()
      queueSave('project.json') // the lists on disk come back
    } finally {
      writes--
    }
  }

  // Reloads the given Scene pages and keeps the Project time; the Scene on screen reopens at its own Scene time.
  let opening = 0 // reloads still opening Scene pages: no edits until they have
  const reload = (list: Slot[]) =>
    tr.reload(async (t) => {
      if (list.length) (opening++, tl.refresh())
      try {
        const { slot, sceneTime } = slotAt(t)
        await Promise.all(list.map((s) => load(s, s === slot ? sceneTime : 0)))
      } finally {
        if (list.length) opening--
        retime() // even after a throw: the list, Notes and Timeline show the lengths and errors the Scenes have now
        renderSceneList() // even after a throw: a stale list would seek by an old Scene index
        notes.renderList() // new Scene lengths and order: flags and labels
        tl.scenes(
          layout.rows().map(({ file, start, end, error }) => ({ file, start, end, thumb: slots.get(file)!.thumb, error: !!error, total: slots.get(file)!.total })),
          layout.duration,
        )
      }
      return { total: layout.duration }
    })

  // Rebuilt after every reload; render() then marks the current Scene. Clicking a Scene seeks to its first Frame.
  // The rebuild marks the playhead's Scene itself, so the highlight never drops out (and stays right if a reload threw
  // and render() does not follow); a changed row slides there.
  const renderSceneList = () => {
    const current = layout.locate(tr.time).scene
    sceneList.replaceChildren(
      ...layout.rows().map(({ file, start, len, error }, i) => {
        const { thumb } = slots.get(file)!
        const item = document.createElement('li')
        item.innerHTML =
          '<button><img alt=""><span class="text"><span class="name"></span><span class="eyebrow"></span><span class="badge" hidden>' + icon('error-circle') + 'Scene error</span></span></button>'
        const button = item.firstElementChild as HTMLButtonElement
        if (thumb) button.querySelector('img')!.src = thumb
        button.querySelector('.name')!.textContent = `${String(i + 1).padStart(2, '0')}  ${file}`
        button.querySelector('.eyebrow')!.textContent = `${len.toFixed(2)}s · ${frameCount(len, project.fps)} F`
        button.querySelector<HTMLElement>('.badge')!.hidden = !error
        button.addEventListener('click', () => (tr.pause(), tr.seek(start)))
        if (i === current) button.setAttribute('aria-current', 'true')
        return item
      }),
    )
    placeHighlight() // rows may have changed height (a Scene error badge)
    rowSizes.disconnect()
    for (const li of sceneList.children) rowSizes.observe(li, { box: 'border-box' }) // the row's whole height, padding too
  }

  let queue = reload(sync())
  // One reload at a time; saves landing meanwhile collapse into one pass over every file saved.
  const saved = new Set<string>()
  const applySaves = async () => {
    const changed = [...saved]
    saved.clear()
    if (changed.includes('project.json')) {
      try {
        const [writing, edited] = [writes, edits]
        const next = (await readProject(dir))!
        if (next === SET_UP) throw new Error(`No project.json in ${folderName(dir)}`) // deleted: the last good Project keeps playing
        // shortcut: a new Design size or fps reopens the page; rebuild in place if that turns out common.
        if (next.size.w !== project.size.w || next.size.h !== project.size.h || next.fps !== project.fps) return location.reload()
        const keep = writing || writes || edited !== edits
        // The app's own writes re-read as the page has them; anything else is someone else's change.
        if (!keep && JSON.stringify([next.scenes, next.audio]) !== JSON.stringify([project.scenes, project.audio])) forget()
        project = keep ? { ...next, scenes: project.scenes, audio: project.audio } : next
        projectError = undefined
        projectState = 'ready'
      } catch (e) {
        projectError = errorText(e)
        projectState = 'error'
      }
      showName(project.name, ` · ${project.fps} fps`)
      void files.refresh() // the Scenes it leaves out and the Audio files it adds
    }
    const fresh = sync()
    const others = changed.filter((f) => f !== 'project.json')
    if (changed.includes('project.json') || others.some(isAudio)) void loadAudio(!others.some(isAudio))
    // A saved file no Scene is named after (a script, an image) may be used by any Scene. Dotfiles and .git
    // (editor swap files, git) are not. Folders never arrive: watchProject drops them.
    const shared = others.some((f) => !slots.has(f) && !isAudio(f) && !/(^|\/)\./.test(f))
    await reload(shared ? [...slots.values()] : [...new Set([...fresh, ...others.filter((f) => slots.has(f)).map((f) => slots.get(f)!)])])
  }
  const queueSave = (file: string) => {
    if (encoding && !encoding.savesWaiting) showProgress(Object.assign(encoding, { savesWaiting: true }))
    if (!saved.size) queue = queue.catch(() => {}).then(applySaves).catch((e) => showError(errorText(e)))
    saved.add(file)
  }
  nexclip.onFileSaved((file) => {
    // Notes never change a Scene. Main sends notes.json only when someone else (Claude) wrote it.
    if (file === 'notes.json') return void notes.reload()
    if (/^notes(\.json\.|\/note-\d+\.png)/.test(file)) return // the Notes' pictures, and temp files of a notes.json write
    if (PROJECT_TMP.test(file)) return // temp files of the app's own project.json write
    void files.refresh() // a file added, changed or deleted
    if (fileKind(file) === 'audio' && !isAudio(file)) return // a sound file off the Timeline: only the Files panel shows it
    queueSave(file)
  })
  exportButton.onclick = () => {
    if (exporting) {
      exporting.abort()
      nexclip.export.abort().catch(() => {}) // also stops ffmpeg if the remux has started; the export's own catch reports
      return
    }
    exportButton.disabled = true
    exportQueued = true
    tr.pause()
    pauseViewer(true)
    tl.refresh()
    // In the reload queue, so a save waits for the Export instead of swapping the Scene page under it.
    queue = queue
      .catch(() => {})
      .then(() => {
        exportQueued = false // exportProject sets exporting from here, or refuses
        if (projectError) return refuse('project.json has an error. Fix it, save, then Export') // its Scene list is not the one on screen
        const resolution = resolutions.find((r) => r.label === picker.value)
        if (!resolution) return refuse('Pick an Export resolution')
        return exportProject(
          project,
          // The length and first Frame the viewer lays out. A broken Scene has no page, so Export refuses it; so does a
          // piece that cannot play, which says why.
          layout.rows().map(({ file, from, to, len, first, error }) => ({
            file, from, to, first,
            frame: error ? null : slots.get(file)!.frame,
            total: len,
            problem: slots.get(file)!.error ? undefined : error,
          })),
          resolution,
        )
      })
      .finally(() => (pauseViewer(false), tl.refresh(), tr.seek(tr.time))) // the viewer shows the transport's Frame again
  }
  await Promise.all([queue, listed])
  exportButton.disabled = false
}

const picker = $('resolution') as HTMLSelectElement
let resolutions: ExportResolution[] = []
// Every Export resolution, 1080p picked; one this machine cannot encode is listed greyed out with the reason.
async function listResolutions(project: Project) {
  resolutions = await exportResolutions(project.size, project.fps, canEncodeVideo)
  picker.replaceChildren(
    ...resolutions.map((r) =>
      Object.assign(document.createElement('option'), {
        value: r.label,
        textContent: `${r.label}${r.unsupported ? ` · ${r.unsupported}` : ''}`,
        title: `${r.w}x${r.h}`,
        disabled: !!r.unsupported,
      }),
    ),
  )
  const usable = resolutions.filter((r) => !r.unsupported)
  // None usable: the default stays picked, greyed out, and preflight says why on Export.
  picker.value = (usable.find((r) => r.label === DEFAULT_RESOLUTION) ?? usable[0])?.label ?? DEFAULT_RESOLUTION
  picker.disabled = false
}

const exportButton = $('export') as HTMLButtonElement
const exportLabel = $('export-label')
const exportStatus = $('export-status')
// Fills the Export button while Frames encode: a transform, so the bar never re-lays out the header.
const exportProgress = $('export-progress')
// Done is the one status in amber, whichever code wrote the text before or after it.
const EXPORTED = 'Exported '
new MutationObserver(() => exportStatus.classList.toggle('done', !!exportStatus.textContent?.startsWith(EXPORTED))).observe(exportStatus, { childList: true })

const COPY_FAILED = 'Could not copy the prompt: '
// Connect and the fix prompt: a failed copy says why in the header's message line, beside the other "could not"
// messages, and the next good copy clears it (only it, never an Export message).
const copyPrompt = (text: string) =>
  nexclip.clipboard.write(text).then(
    () => {
      toast('Prompt copied')
      if (exportStatus.textContent?.startsWith(COPY_FAILED)) exportStatus.textContent = ''
      return true
    },
    (e) => ((exportStatus.textContent = COPY_FAILED + errorText(e)), false),
  )
let exporting: AbortController | null = null
// Export clicked but still waiting in the reload queue (a Scene reload ahead of it): a Project switch is refused already.
let exportQueued = false
// The picker is locked while an Export runs: the resolution was read when it started.
function setExporting<C extends AbortController | null>(ctl: C) {
  picker.disabled = !!ctl
  $('export-paused').hidden = !ctl // render() draws nothing from here (#123), so the stage says why
  exporting = ctl
  return ctl
}
// From the Export click until it ends or is refused (#123): play, step, their keys and new Notes are off. Seeks still
// move the playhead and labels. The click's seek redraws the playhead's Frame after.
let viewerPaused = false
function pauseViewer(on: boolean) {
  viewerPaused = on
  for (const id of ['play', 'back', 'fwd', 'note', 'pen']) ($(id) as HTMLButtonElement).disabled = on
}
const refuse = (why: string) => void ((exportButton.disabled = false), (exportStatus.textContent = why))
// Set while Frames encode. A save that lands then waits in the reload queue; the status says so, or it looks lost.
let encoding: { done: number; savesWaiting: boolean } | null = null
const showProgress = (e: typeof encoding) => {
  if (!e) return
  exportProgress.style.transform = `scaleX(${e.done})`
  exportStatus.textContent = `Exporting ${Math.floor(e.done * 100)}%${e.savesWaiting ? ' · saves apply after Export' : ''}`
}

type ExportPages = { scenes: { canvas: HTMLCanvasElement; renderAt: (t: number) => unknown; total: number; first: number }[]; close: () => void }
type ExportPiece = ScenePiece & { first: number; frame: HTMLIFrameElement | null; total: number; problem?: string }

// A Scene page's output canvas and renderAt (ADR 0001), or null when it has lost either.
function drawable(frame: HTMLIFrameElement, total: number, first = 0) {
  const canvas = frame.contentDocument?.querySelector<HTMLCanvasElement>('canvas#c')
  const renderAt = (frame.contentWindow as unknown as SceneWindow | null)?.renderAt
  return canvas && typeof renderAt === 'function' ? { canvas, renderAt, total, first } : null
}

/**
 * Exports every Scene piece, in Project time order, as one MP4 at the given Export resolution. `frame` is the viewer's
 * page for that Scene, null when the piece has a Scene error.
 */
async function exportProject(project: Project & { name: string }, list: ExportPiece[], resolution: ExportResolution) {
  const broken = list.find((s) => !s.frame || !drawable(s.frame, s.total))
  if (broken?.problem) return refuse(`Scene ${broken.problem}. Fix it, save, then Export`)
  if (broken) return refuse(`Scene ${broken.file} is not open. Fix its Scene error, save, then Export`)
  exportButton.disabled = true // no second Export while the checks and the save dialog are open
  const ctl = setExporting(new AbortController()) // from here a Project switch is refused, the checks and save dialog included
  let path: string | null = null
  let pages: ExportPages | undefined
  try {
    if (await preflight(project, resolution)) {
      // At the Design size the viewer's own pages draw the Export, as they already are; any other size opens each Scene
      // again at ?scale=. Either way every page is open before the first Frame, so a save never lands mid-file.
      if (resolution.scale === 1) pages = { scenes: list.map((s) => drawable(s.frame!, s.total, s.first)!), close: () => {} }
      else {
        exportStatus.textContent = `Opening Scenes at ${resolution.w}x${resolution.h}`
        exportLabel.textContent = 'Cancel' // a Scene may take up to 15 s to open
        exportButton.disabled = false
        pages = await openForExport(project.size, project.fps, list, resolution, ctl.signal)
        exportLabel.textContent = 'Export'
        exportButton.disabled = true
        // Clears only its own line: a refusal shown meanwhile (a Project switch) stays.
        if (exportStatus.textContent?.startsWith('Opening Scenes')) exportStatus.textContent = ''
      }
      // Checked before the save dialog, so the user never picks a file for nothing. The lengths are the pages' own.
      if (!pages.scenes.some((s) => frameCount(s.total, project.fps) > 0)) throw new Error('The video has no length. Set window.TOTAL in a Scene, save, then Export')
      path = await nexclip.export.begin(project.name.replace(/[\\/:*?"<>|]/g, '-') + '.mp4', project.audio) // a name Windows accepts
    }
  } catch (e) {
    exportStatus.textContent = ctl.signal.aborted ? 'Export cancelled' : `Export failed: ${errorText(e)}`
  } finally {
    exportButton.disabled = false
    if (!path) {
      setExporting(null)
      exportLabel.textContent = 'Export'
      pages?.close()
    }
  }
  if (!path || !pages) return
  exportLabel.textContent = 'Cancel'
  try {
    encoding = { done: 0, savesWaiting: false }
    exportProgress.style.transform = 'scaleX(0)'
    exportProgress.hidden = false
    await exportVideo({
      scenes: pages.scenes,
      fps: project.fps,
      sink: nexclip.export,
      signal: ctl.signal,
      onProgress: (done) => showProgress(encoding && Object.assign(encoding, { done })),
    })
    encoding = null
    ctl.signal.throwIfAborted()
    exportStatus.textContent = 'Finishing MP4'
    await nexclip.export.finish()
    exportStatus.textContent = EXPORTED + path
  } catch (e) {
    await nexclip.export.abort().catch(() => {}) // the status below matters more than a leftover temp file
    exportStatus.textContent = ctl.signal.aborted ? 'Export cancelled' : `Export failed: ${e instanceof Error ? e.message : e}`
  } finally {
    encoding = null
    exportProgress.hidden = true
    setExporting(null)
    exportLabel.textContent = 'Export'
    pages.close()
  }
}

/** Says why an Export cannot start, or returns true. */
async function preflight(project: Project, resolution: ExportResolution) {
  const say = (text: string) => ((exportStatus.textContent = text), false)
  const media = await nexclip.media()
  if (!media.ffmpeg || !media.ffprobe) return say(`${ffmpegDetail(media)}. Install it, then restart NexClip`)
  await nexclip.export.check(project.audio)
  if (!(await canEncodeVideo(resolution.w, resolution.h, project.fps))) return say(`This machine cannot encode H.264 at ${resolution.w}x${resolution.h} ${project.fps} fps`)
  return true
}

/**
 * Opens each Scene file again once, one after another, in a hidden page of its own at ?scale=, so the Export draws every Frame at
 * the Export resolution rather than upscaling. Each page reads its Scene file as it is now. close() removes them.
 * shortcut: every Scene has two pages while exporting (WebGL Scenes hold two contexts each; Chromium keeps about 16);
 * open one at a time during the encode if long WebGL Projects lose contexts, once saves can be held back for it.
 */
async function openForExport(size: Size, fps: number, pieces: ScenePiece[], resolution: ExportResolution, signal: AbortSignal): Promise<ExportPages> {
  const frames: HTMLIFrameElement[] = []
  const close = () => frames.forEach((f) => f.remove())
  // Cancel stops the wait at once; a page still opening is removed and its own timeout settles unseen.
  const cancelled = new Promise<never>((_, fail) => signal.addEventListener('abort', () => fail(new Error('Export cancelled')), { once: true }))
  const open = async () => {
    const pages = new Map<string, NonNullable<ReturnType<typeof drawable>>>()
    for (const file of new Set(pieces.map((p) => p.file))) {
      signal.throwIfAborted()
      const frame = Object.assign(document.createElement('iframe'), { className: 'export', width: String(resolution.w), height: String(resolution.h) })
      frame.dataset.export = file
      frames.push(frame)
      document.body.append(frame)
      const loaded = new Promise((r) => frame.addEventListener('load', r, { once: true }))
      frame.src = `${projectUrl(file)}?scale=${resolution.scale}&v=${Date.now()}` // ?v=: never a cached copy from before a save
      await loaded
      // One at a time, so each Scene gets openScene's whole 15 s however many there are.
      const { total } = await openScene(frame.contentWindow as unknown as SceneWindow, size, 0, resolution.scale).catch((e) =>
        Promise.reject(new Error(`${file}: ${errorText(e)}`)),
      )
      const scene = drawable(frame, total)
      if (!scene) throw new Error(`${file}: Scene lost its canvas#c or renderAt`)
      pages.set(file, scene)
    }
    // Each piece keeps its part of the length its page reports now; a whole Scene keeps all of it.
    return pieces.map((piece) => {
      const page = pages.get(piece.file)!
      const { first, count, error } = pieceFrames(piece, page.total, fps)
      if (error) throw new Error(`${piece.file}: ${error}`)
      const cut = piece.from !== undefined || piece.to !== undefined
      return { ...page, first, total: cut ? count / fps : page.total }
    })
  }
  try {
    return { scenes: await Promise.race([open(), cancelled]), close }
  } catch (e) {
    close()
    throw e
  }
}


function wireTransport(fps: number, render: (t: number) => unknown, audio: ReturnType<typeof createAudio>) {
  const scrub = $('scrub') as HTMLInputElement
  const play = $('play')
  const [time, frameNo] = [$('time'), $('frame-no')]
  scrub.step = String(1 / fps)
  const fail = (t: number, e: unknown) => {
    tr.pause()
    play.classList.remove('playing') // an async failure lands after draw already set the icon
    play.setAttribute('aria-label', 'Play')
    showError(`renderAt(${t.toFixed(2)}) failed: ${errorText(e)}`)
  }
  const tr = createTransport({
    fps,
    total: 0,
    // A suspended context's clock stands still, so scheduling now would start the sound late: wait, then join in.
    onPlay: (t) => (audio.context.state === 'suspended' ? void audio.context.resume().then(() => tr.playing && audio.play(tr.time)) : audio.play(t)),
    onStop: () => audio.stop(),
    draw(t) {
      // A Scene that throws stops playback instead of leaving it stuck on Pause.
      try {
        Promise.resolve(render(t)).catch((e) => fail(t, e))
      } catch (e) {
        fail(t, e)
      }
      scrub.max = String(tr.end)
      scrub.value = String(t)
      time.textContent = `${t.toFixed(2)}s`
      frameNo.textContent = `F ${tr.frame}`
      play.classList.toggle('playing', tr.playing)
      play.setAttribute('aria-label', tr.playing ? 'Pause' : 'Play')
    },
  })
  const toggle = () => (tr.toggle(), tr.seek(tr.time)) // seek refreshes the play icon
  play.addEventListener('click', toggle)
  $('back').addEventListener('click', () => tr.step(-1))
  $('fwd').addEventListener('click', () => tr.step(1))
  scrub.addEventListener('input', () => (tr.pause(), tr.seek(Number(scrub.value))))
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLTextAreaElement) return // typing a Note
    const action = { Space: toggle, ArrowLeft: () => tr.step(-1), ArrowRight: () => tr.step(1) }[e.code]
    if (!action) return
    e.preventDefault() // stops a focused button or slider from also acting on the key
    if (viewerPaused) return // an Export runs
    if (!(e.code === 'Space' && e.repeat)) action() // holding space would flicker play / pause
  })
  return tr
}


// Set-up state (GLOSSARY): the folder has no project.json yet. Files works; Scenes, Timeline, Export, Note and Pencil wait
// for Claude to write it.
function showSetUp(dir: string) {
  showName(folderName(dir), ' · set up')
  stage.insertAdjacentHTML(
    'beforeend',
    '<div class="set-up"><h2>Drop your files in.<br><b>Your agent builds the rest.</b></h2><p>Put pictures, PDFs and audio in the folder. Then Connect Agent and paste the prompt into your AI agent.</p></div>',
  )
  for (const id of ['scenes-waiting', 'timeline', 'tl-waiting', 'note-tools']) $(id).hidden = false
  for (const id of ['tl-scroll', 'zoom']) $(id).hidden = true
  for (const id of ['note', 'pen']) ($(id) as HTMLButtonElement).disabled = true
  $('files-empty').textContent = 'Empty folder. Copy pictures, PDFs, audio or fonts into it (or drop them on this window). They show here as they land.'
  const files = wireFiles({ dir, scenes: () => [], audio: () => [], place: () => files.say($('tl-waiting').textContent ?? '') })
  nexclip.onFileSaved((file) => reopenOn(file) || PROJECT_TMP.test(file) || void files.refresh())
  // A project.json written while the page read the folder sent its event before anyone listened: look once more.
  void fetch('/project/project.json', { method: 'HEAD', cache: 'no-store' }).then((r) => r.status !== 404 && location.reload())
}

// Switching Projects reloads the page from main, so every open starts from a clean page.
async function switchProject(open: () => Promise<string | undefined>) {
  if (exporting || exportQueued) return void (exportStatus.textContent = 'Cancel the Export before opening another Project')
  ;($('projects') as HTMLDetailsElement).open = false
  const problem = await open().catch(errorText)
  if (problem) exportStatus.textContent = problem
}
const chooseProject = () => switchProject(nexclip.project.choose)
$('open-folder').addEventListener('click', chooseProject)
window.addEventListener('dragover', (e) => e.preventDefault()) // without it a drop navigates the window to the file
// A drop anywhere: one folder opens as a Project, files are copied into the open one (the Files panel says what happened).
window.addEventListener('drop', async (e) => {
  e.preventDefault()
  const files = [...(e.dataTransfer?.files ?? [])]
  if (!files.length) return
  if (!checked) return void ($('setup-status').textContent = 'Install what is missing first, then drop it again')
  ;($('projects') as HTMLDetailsElement).open = false
  const message = await nexclip.project.drop(files, !exporting && !exportQueued).catch(errorText)
  if (message) ($('files').hidden ? exportStatus : $('files-status')).textContent = message
})

// Listed twice: the Projects menu and Settings.
const recentButtons = (recent: string[]) =>
  recent.map((dir) => {
    const item = Object.assign(document.createElement('button'), { innerHTML: icon('history'), title: dir })
    item.append(folderName(dir))
    item.addEventListener('click', () => switchProject(() => nexclip.project.openRecent(dir)))
    return item
  })
// Nothing opens until the Setup window's checks pass (#89): Open folder, drops and recent Projects wait for it.
let checked = false
const ready = wireSetup().then(() => {
  checked = true
  ;($('open-folder') as HTMLButtonElement).disabled = false
})
const state = ready.then(() => nexclip.project.state())
// Settings works even when the Project state cannot be read: the encoder status matters most then.
void ready.then(() => Promise.all([state.catch(() => ({ recent: [] })), nexclip.settings.get()])).then(([{ recent }, settings]) =>
  wireSettings(recentButtons(recent), settings),
).catch((e) => console.error('[nexclip] Settings could not start:', e)) // it stays disabled; the console says why
state
  .then(async ({ current, recent, session, instructions, opened }) => {
    $('recent').replaceChildren(...recentButtons(recent))
    const project = await readProject(current).catch((e) => {
      showError(errorText(e), 'Project error')
      nexclip.onFileSaved(reopenOn)
      // A fix saved while the page read it sent its event before anyone listened: read once more, reopen if it changed.
      void readProject(current).then(() => location.reload(), () => {})
    })
    if (current) {
      void wireAgentStatus(opened) // shows Connect once it knows which face it has
      projectState = project === SET_UP ? 'set-up' : project ? 'ready' : 'error'
      $('connect').addEventListener('click', () =>
        copyPrompt(connectPrompt({ project: current, session, instructions: instructions.build, state: projectState })),
      )
    }
    if (project === SET_UP) return showSetUp(current!)
    if (project) return openProject(current!, project, session, instructions).catch((e) => showError(errorText(e)))
    if (project === null) {
      showError('Open a Project folder, or drop one on the window.', 'No Project')
      const open = Object.assign(document.createElement('button'), { className: 'primary', innerHTML: icon('folder-open') + 'Open folder' })
      open.addEventListener('click', chooseProject)
      stage.querySelector('.error')!.append(open)
    }
  })
  .catch((e) => showError(errorText(e), 'Project error'))
