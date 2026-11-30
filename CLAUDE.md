# NexClip

A desktop video editor where your AI agent writes every scene as code. You hand it references and a direction, it builds
the scenes, you mark notes on frames, it fixes them, you export MP4. No AI image or video model.

Owner and author: Matt Tyrone De Leon. Repository: `Matilukto/NexClip`.

## Decisions

| Decision | Choice |
|---|---|
| Shell | Desktop app (Electron), its own window and taskbar icon |
| Presets | Short-form: 9:16 safe zone guide, FB / Reels / YouTube export presets, captions from a voice track (not built yet) |
| Audience | For the owner only for now. The repository stays private until it is ready to share |

Read `GLOSSARY.md` and `docs/adr/`. Approved designs and build plans are in `docs/superpowers/`.

**Look**: before any UI work, read `docs/design/look.md`.

## Rules

- `skills/`, `scripts/` and `examples/` are deliberate top-level folders, outside `src/`.
- Secrets (API keys) never enter the repo.
- Keep `LICENSE`'s existing copyright lines and third-party notices.
- Icons are from Lucide, all in `src/renderer/icons.ts`: copy in only the icons the app uses.
- Smallest change that fully solves the task, no abstractions or options nobody asked for, reuse before adding. Every
  task still starts with a failing test.
- e2e: before writing or debugging an e2e test, a shot or any app launcher, read `docs/agents/e2e.md`.
- Throwaway scripts, logs and shots go in `.scratch/` (gitignored).
- On Windows, run tests from an uppercase drive path (`D:\...`): with `d:\` every Vitest file fails to load.
