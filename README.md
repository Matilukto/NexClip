# NexClip

**A motion design and video editor made for Claude Code.** You describe the video; Claude Code writes every Scene as
code; you review it, point at what to change, and export an MP4. No AI image or video model, no keyframes to drag.

By Matt Tyrone De Leon.

## How it helps

Claude Code can already write animation as code. Without NexClip, though, you can't see a frame of it, point at a
spot to fix, or get an MP4 out. NexClip supplies those parts:

- **Brief in, video out.** Drop a brief, a logo, fonts and a voiceover into a folder and ask Claude Code for "a NexClip
  video from this brief". The bundled skill plans the shots and writes one HTML canvas page per Scene for 9:16, 16:9
  or 1:1.
- **See every Frame.** NexClip plays the real Scene pages with your audio, frame-accurately. It reloads a Scene the
  moment Claude saves it, so you watch the fix land.
- **Point instead of describe.** Pause, press **N** and click the spot, draw a path with **P**, or mark a span on the
  Timeline. Then **Copy Prompt** and paste it into Claude Code. Claude reads each Note's Frame and position, fixes the
  Scene, checks it with a still and ticks the Note off while you watch.
- **Export without a render farm.** MP4 (H.264) at 720p, 1080p, 1440p or 4K. The same code that draws the preview
  draws the export, so what you approved is what you get.
- **Yours to edit.** A Project is a plain folder: `project.json`, the Scene pages, your files and `notes.json`. Open it
  in any editor, put it in git, hand it to someone else.

## Editing the cut

Click a piece on the Timeline to select it. Every edit saves to `project.json` at once; your Scene and sound files are
never changed, and the Export plays exactly what the preview plays.

| Do this | How |
|---|---|
| Cut the selected piece at the playhead | **Cut** or **S** |
| Remove the selected piece from the video | **Delete** button or **Delete** key (also Backspace on a Mac) |
| Trim | Drag a piece's edge. Drag it back to restore |
| Move | Drag a Scene piece to a new place, or a sound to a new time. Arrow keys nudge a selected sound by one Frame |
| Undo | **Undo** or **Ctrl+Z** |
| Redo | **Redo**, **Ctrl+Y** or **Ctrl+Shift+Z** |

On a Mac, Cmd replaces Ctrl. Drag the ruler or empty space to scrub. With Note mode on, dragging picks a span instead.
Removing Scene pieces closes the gap; removing a sound leaves one, and sound does not move with the Scenes. Undo history
lasts until the Project is closed or reloaded. If Claude (or you, in a text editor) changes the cut in `project.json`
while it is open, NexClip takes that version and forgets the history rather than overwrite it.

## Run from source

Windows 10 or 11, or a Mac with Apple silicon. Needs:

- Node 24, or 26 and newer (`npm ci` stops on any other: vitest skips Node 25)
- ffmpeg 4.4 or newer on your PATH, with ffprobe (Export encodes with them)
- [Claude Code](https://claude.com/claude-code) on your PATH (Claude writes the Scenes)
- the NexClip skill in `~/.claude/skills/nexclip` (NexClip installs it for you, see below)
- Chrome or Edge (Claude checks each Scene with a still from it; Windows ships with Edge)

```sh
npm ci
npm run dev
```

NexClip checks all of these on every launch. While one is missing, the Setup window stands in for the editor and
nothing opens. It shows the install command for your OS with a Copy button (NexClip never runs an installer) and an
**Install skill** button. With Claude Code found, **Copy Prompt** copies one prompt that has Claude run the other
install commands. Install what is missing, then press **Re-check**. Settings lists the same checks.

Open a Project folder with the "Open folder" button, or drop the folder on the window. `examples/` holds two. Drop any
other file on the window to copy it into the open Project: it shows in the Files panel, and audio files drag from there
onto the Timeline.

## The NexClip skill

`skills/nexclip/` is a [Claude Code](https://claude.com/claude-code) skill that turns a folder with a brief and
references into a Project: it asks the format (9:16, 16:9 or 1:1), writes `project.json` and one page per Scene
from the 2D canvas starter (`skills/nexclip/starter-2d.html`), and checks every Scene with a still before handing over.

The Setup window installs it into `~/.claude/skills/nexclip` (**Install skill**), and offers **Update skill** whenever
your copy differs from this checkout's, by a hash of every file. Update asks first, since it replaces the whole folder.

Then, in Claude Code, in a folder holding your `brief.md` and references: "make a NexClip video from this brief".
Open that folder in NexClip when Claude is done.

Pin Notes on the Frames you want changed, then tell Claude "fix the Notes". It fixes the Scenes, checks each fix with
a still and sets the Notes done (`skills/nexclip/mark-done.mjs`, needs Node 18 or later); NexClip reloads the Scenes
and turns each fixed Note into a check while you watch.

The Scene contract every page follows is [ADR 0001](docs/adr/0001-scene-contract.md).

## Test

```sh
npm run typecheck
npm test
npm run e2e
npm run dist   # this OS's installer into release/
```

e2e and shots keep the NexClip window see-through, click-through and unfocused; `NEXCLIP_HIDDEN=0 npm run e2e` shows it
for debugging.

## License

MIT, see [LICENSE](LICENSE). NexClip started from MIT-licensed code; its copyright notice is kept there. The icons are
from Lucide and the fonts are under the SIL Open Font License, each with its own notice.
