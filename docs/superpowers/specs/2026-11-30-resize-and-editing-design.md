# Design: resizable layout and manual editing

Date: 2026-11-30. Status: waiting for approval.

Lines marked **(my call)** were not discussed. Check those first.

## Why

This app will become the owner's own product, with a new name and design. Right now, changing timing means asking
Claude. The owner wants to cut and re-time Scenes and sound by hand. The Timeline also grows too tall and leaves the
preview too small. The app is for the owner only for now, and may be shared later.

## Goals

1. The owner sets how much room the Timeline, side panels and preview get.
2. The owner can cut, delete, trim and move Scenes and sound in the app, with buttons and keyboard shortcuts.
3. Preview and Export always show the same cuts, without Claude.
4. Claude understands the cuts and keeps them.

**Not in this design:** new name or visual design, transitions, speed changes, volume controls, fades, freeze frame,
sound from Video files, linking sound to a Scene, duplicating pieces, resizing Files against the Scene list.

**It has failed if:** a cut changes or deletes a Scene file or sound file, Export differs from preview, Claude's change
to `project.json` is silently overwritten, or an existing Project stops opening or plays differently.

## Approaches

| Approach | Trade-off | Result |
|---|---|---|
| Edits saved as Notes, Claude changes the code | Small app change. No result until Claude runs; costs usage; can go wrong | Rejected |
| **The app saves which part of each Scene and sound to play** | Instant, no Claude needed, files untouched. More app work | **Picked** |
| The app rewrites Scene code | Scenes are coded in different ways, so this breaks easily | Dropped |

For sound when Scenes are cut or moved:

| Approach | Trade-off | Result |
|---|---|---|
| **Sound stays where it is** | Simple, music stays continuous. Voice and effects may need moving by hand | **Picked** |
| Linked sound follows its Scene | Stays aligned. Much more work for cuts and sounds over two Scenes | Later, if needed |

## Stage 1: resizing

Build and release this first. It does not depend on Stage 2.

Three dividers:

```text
| Files / Scenes ║ Preview                 ║ Notes |
|                ║                         ║       |
|                ╠═════════════════════════════════╣
|                ║ Timeline                        |
```

- Drag the divider above the Timeline to set its height. Drag the others to set each side panel's width. The preview
  takes the rest and keeps the video's shape.
- When sound rows do not fit, they scroll up and down. The ruler, Note markers and Scene strip stay in view, and the
  playhead stays across all visible rows.
- Until the owner drags it, the Timeline fits its content, up to 40% of the editor's height. **(my call)**
- Limits **(my call)**: left column 180 to 420 px, Notes 240 to 480 px. The preview column keeps at least 390 px of
  width, which is what the smallest window (1000 x 700) gives it today. The Timeline can't hide its title bar, ruler,
  Note markers or Scene strip, and can't push the preview window below 300 px tall.
- A smaller window shrinks panels to fit. The saved sizes return when there is room.
- Sizes are saved on this computer and apply to every Project. Double-click a divider to restore its default.
- Dividers can be focused and moved with the arrow keys. **(my call)**

## Stage 2: editing

### Words

A **piece** is one block on the Timeline: part of a Scene, or part of a sound. Add it to `GLOSSARY.md`, which also needs
its Scene list, Timeline and Audio file entries updated.

### project.json

Both additions are optional, so existing Projects work unchanged.

```json
{
  "scenes": [
    { "file": "scene-1.html", "to": 2 },
    { "file": "scene-1.html", "from": 4 },
    "scene-2.html"
  ],
  "audio": [
    { "file": "music.mp3", "start": 0, "volume": 0.8, "to": 5 },
    { "file": "music.mp3", "start": 5, "volume": 0.8, "from": 8 }
  ]
}
```

- A Scene entry is a file name (the whole Scene) or `{file, from, to}` in Scene time seconds.
- A sound entry's `from` and `to` are seconds inside the sound file. `start` is still Project time.
- No `from` means the beginning. No `to` means the end, so if Claude makes a Scene longer, its last piece grows too.
- `from` must be 0 or more and `to` greater than `from`.
- The app writes times on whole Frames, and writes a plain file name when a Scene piece has neither value.
- Scene pieces use one rounding rule for `from` and `to` (first Frame at or after the time), so two pieces that meet
  never repeat or skip a Frame. A Scene piece's first picture is Scene time at that first Frame.
- If Claude shortens a Scene, a `to` past the end stops at the end. A piece whose `from` is at or past the end shows a
  Scene error and blocks Export, like any broken Scene. The owner can delete it. **(my call)**

### Controls

Toolbar in the Timeline's title bar:

```text
[Undo] [Redo] | [Cut  S] [Delete  Del]            [Mute] [-] [+] [Fit]
```

| Button | Shortcut | Enabled when |
|---|---|---|
| Cut | S | The playhead is inside the selected piece, not on its first Frame |
| Delete | Delete | A piece is selected, and it is not the only Scene piece |
| Undo | Ctrl+Z | There is an edit to undo |
| Redo | Ctrl+Y or Ctrl+Shift+Z | There is an edit to redo |

- On a Mac, Cmd replaces Ctrl. Shortcuts do nothing while typing, where Ctrl+Z keeps its usual text undo.
- Buttons are dimmed when unavailable, during Export, while Scenes load and while `project.json` has an error. Hover
  shows the action and shortcut.
- One piece is selected at a time and is clearly outlined. Clicking a piece selects it and moves the playhead there.
- **Cut** splits at the playhead. The Frame under the playhead starts the second piece. Nothing is removed.
- **Delete** removes the piece from the video. Files stay in the Project. Later Scene pieces close the gap. Sound
  pieces leave a gap.
- **Trim:** drag either edge. A piece can't go past its source's beginning or end, or below one Frame. Dragging an
  edge back restores what was trimmed. Trimming a sound's left edge changes `start` too, so what remains plays at the
  same moment. It stops at Project time 0.
- **Move:** drag a Scene piece to a new place in the order. Drag a sound piece to a new time. Sounds may overlap and
  are mixed, as today. Arrow keys still move a selected sound by one Frame.
- **This changes dragging (my call):** drag on the ruler or empty space to scrub. Dragging a piece moves it. With Note
  mode on, dragging still picks a span.
- A broken Scene's piece can be moved or deleted, but not cut or trimmed.
- Pieces of the same sound file share a row while they don't overlap, so cutting does not make the Timeline taller.
  **(my call)** The remove button on each sound is replaced by the Delete button and key. **(my call)**
- The Scene list shows one row per Scene piece, with its length. Pieces of one Scene share its thumbnail. **(my call)**

### Preview and Export

- Both work out the same piece layout, so they can't disagree.
- A Scene is still one loaded page, even with several pieces. Pieces only choose which Scene times are drawn. The Scene
  contract (ADR 0001) does not change.
- A cut sound plays only its `from` to `to` part, in both the editor and the ffmpeg mix. Waveforms show that part.

### Undo and saving

- Undo and redo cover every Timeline edit, including adding and moving sound.
- History lasts until the Project is closed or reloaded. **(my call)**
- If someone else (Claude, or a text editor) changes `scenes` or `audio`, history is cleared, so undo can't wipe that
  change. Other changes to the file keep history.
- Every edit saves at once. The app now writes `scenes` as well as `audio`, and leaves other keys as they are.
- Before writing, the app checks that `scenes` and `audio` on disk still match what the edit started from. If not, it
  refuses the edit, reloads the file and tells the owner. A write landing in the split second between check and save is
  the same small risk the app has today (ADR 0004).
- Record this in a new ADR that updates ADR 0004.

### Notes

A Note still belongs to a Scene file and a Scene time.

- It appears in whichever piece now holds that time. If two pieces hold it, the first wins.
- If no piece holds it, but the Scene still has that time, flag it **cut from video**. It stays in the list with no
  Timeline marker. Undo or restoring the trim brings it back.
- If the Scene itself no longer has that time, the existing "past its Scene end" behaviour stays.
- A span whose start survives but loses part of its content is flagged **partly cut**. **(my call)**
- Splitting a Scene must not by itself flag a span as "Scenes around this span changed". The current check compares
  neighbouring file names, so it has to allow for pieces.

### Claude

Update `skills/nexclip/SKILL.md` and `fix-notes.md`:

- Explain the new `project.json` forms and how to find where a Note or span now plays.
- Keep the owner's pieces, order and sound edits unless asked to change them.
- If a requested fix moves the timing inside a cut Scene, check what each piece now shows and tell the owner. Don't
  change `from` or `to` without asking.
- Leave a **cut from video** Note open and tell the owner.

NexClip's Setup window will then ask the owner to update the installed skill.

## Constraints

- Follow `CLAUDE.md`: failing test first, smallest change that does the job, `docs/design/look.md` before UI work, and
  icons only through `src/renderer/icons.ts`. New toolbar icons come from Lucide, covered by its notice in `LICENSE`.
- `CODING_STANDARDS.md` applies. Its layout rule uses the sketches here as the reference.
- Existing tests that expect the old dragging, remove button or fixed layout change with it.
- Dependencies are installed and a test baseline exists.
- The updater points to `Matilukto/NexClip`. While that repository is private, it finds no updates.

## How we know it works

- **Resizing:** at 1000 x 700 and 1440 x 900, with eight sound rows, the preview keeps its minimum size, every sound row
  can be reached, and sizes survive a restart.
- **Cuts:** cut out the middle of a Scene and a sound. Preview and exported MP4 have the same Frame count and show and
  play the same parts. Scene and sound files are byte for byte unchanged.
- **Safety:** an old `project.json` plays as before. Undo returns the earlier edit. Changing the file outside the app
  during editing never loses that change.
- **Notes:** deleting the piece under a Note flags it; undo restores it.

## Left to the builder

Code structure, how dividers and history are implemented, where panel sizes are stored, exact styling within the
current look, and wording of short messages. `src/renderer/main.ts` holds the Timeline in 1,150 mixed lines; moving
the Timeline into its own module as part of this work is reasonable.
