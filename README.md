# NexClip

**A motion design and video editor made for AI coding agents.** You describe the video; your agent writes every Scene as
code; you review it, point at what to change, and export an MP4. No AI image or video model, no keyframes to drag.

By Matt Tyrone De Leon.

## How it helps

An AI coding agent can already write animation as code. Without NexClip, though, you can't see a frame of it, point at a
spot to fix, or get an MP4 out. NexClip supplies those parts:

- **Brief in, video out.** Drop a brief, a logo, fonts and a voiceover into a folder, open it in NexClip, click
  **Connect Agent via Prompt** and paste the prompt into your agent. It plans the shots and writes one HTML canvas page
  per Scene for 9:16, 16:9 or 1:1.
- **See every Frame.** NexClip plays the real Scene pages with your audio, frame-accurately. It reloads a Scene the
  moment your agent saves it, so you watch the fix land.
- **Point instead of describe.** Pause, press **N** and click the spot, draw a path with **P**, or mark a span on the
  Timeline. Then **Copy Prompt** and paste it into your agent. It reads each Note's Frame and position, fixes the
  Scene, checks it with a still and ticks the Note off while you watch.
- **Export without a render farm.** MP4 (H.264) at 720p, 1080p, 1440p or 4K. The same code that draws the preview
  draws the export, so what you approved is what you get.
- **Yours to edit.** A Project is a plain folder: `project.json`, the Scene pages, your files and `notes.json`. Open it
  in any editor, put it in git, hand it to someone else.

## Which agents work

NexClip is not tied to one agent and checks for none. An agent needs to:

- read and edit files on your computer (a chat website without that access will not work);
- run commands and look at pictures, to check its own work (marking Notes done also needs Node 18 or later).

It may ask your permission to read NexClip's instructions, which sit outside your Project folder.

An agent is **tested** only after a real run: it connects from the copied prompt, builds a short video and fixes a Note.

| Agent | Status |
|---|---|
| Claude Code | Tested on Windows, 2026-11-30: connected from the copied prompt, built a short video and fixed a Note |
| Codex | May work. Not yet run |
| Other agents with the access above | May work. Not yet run |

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
lasts until the Project is closed or reloaded. If your agent (or you, in a text editor) changes the cut in `project.json`
while it is open, NexClip takes that version and forgets the history rather than overwrite it.

## Run from source

Windows 10 or 11, or a Mac with Apple silicon. Needs:

- Node 24, or 26 and newer (`npm ci` stops on any other: vitest skips Node 25)
- ffmpeg 4.4 or newer on your PATH, with ffprobe (Export encodes with them)
- Chrome or Edge (your agent checks each Scene with a still from it; Windows ships with Edge)
- the NexClip skill, installed (NexClip does it for you, see below)
- to make or change Scenes, an AI agent (see "Which agents work")

```sh
npm ci
npm run dev
```

NexClip checks ffmpeg, the browser and its skill on every launch. While one is missing, the Setup window stands in for
the editor and nothing opens. It shows the install command for your OS with a Copy button (NexClip never runs an
installer) and an **Install skill** button. **Copy Prompt** copies one prompt that has your agent run the install
commands. Install what is missing, then press **Re-check**. Settings lists the same checks.

Open a Project folder with the "Open folder" button, or drop the folder on the window. `examples/` holds two. Drop any
other file on the window to copy it into the open Project: it shows in the Files panel, and audio files drag from there
onto the Timeline.

## The NexClip skill

`skills/nexclip/` holds the instructions for an agent: how to turn a folder with a brief and references into a Project
(it asks the format, writes `project.json` and one page per Scene from `starter-2d.html`, and checks every Scene with a
still), and how to fix Notes (`fix-notes.md`, then `mark-done.mjs`).

**It must be installed.** With it, your agent can start from your words alone ("make a NexClip video from this brief").
**Install skill**, in the Setup window, copies it into both of these folders in your user folder:

| Folder | Read by |
|---|---|
| `.claude/skills/nexclip` | Claude Code |
| `.agents/skills/nexclip` | Codex, according to its documentation (not yet confirmed here); other agents may use it too |

An agent that reads neither folder still works from a copied prompt. The prompts NexClip copies (**Connect Agent via
Prompt**, and **Copy Prompt** in the Notes window) name the app's own copy, so they always match your NexClip. When an
installed copy differs from your NexClip's, the Setup window asks you to **Update skill** before opening (an old copy
does not know about cuts). Update names the folders it replaces and asks first; your changes to them are lost. Settings >
Setup has the same button, for a copy removed or changed while NexClip runs.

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
