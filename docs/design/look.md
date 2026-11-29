# Look: ink + amber + grain

The current look. A redesign is planned; until then, keep to this.

Every value lives in `src/renderer/styles/tokens.css`; the names below are its variables. A new colour or size goes
there as a variable before any UI uses it.

- Ground: warm ink `--bg` with the fine grain tile (`src/renderer/styles/grain.png`) over it. Panels one step
  lighter: `--panel`, `--panel-2`.
- One accent: amber `--accent`. Used on the main action, the key words of a headline, the active file or tab, and
  small mono labels. Nothing else is coloured, except the logo (`logo.md`).
- Text: cream `--text`, muted `--muted`, dim `--dim`.
- Type: Archivo Black (`--display`) for headlines, heavy and tight; a clean sans (`--sans`) for body; mono
  (`--mono`) in small caps with wide tracking for eyebrows and labels.
- Panels are windows: thin 1 to 2 px frame `--frame`, `--radius` corners, a title bar with a title. Windows may
  overlap.
- Main button: solid amber, dark text, heavy caps, small arrow.
- Interface colour stays flat: no glow, no gradient on text, no second accent colour.

## Light

Settings > Appearance > Theme picks Dark (the default), Light, Glass or System. Light is the same tokens again under
`:root[data-theme='light']` in `tokens.css`: warm paper `--bg`, panels a step lighter (`--panel`) and darker
(`--panel-2`), ink `--text`. The grain stays, lighter (`--grain-blend`: soft-light instead of overlay). Nothing else
changes: same type, same single amber. Glass is frosted white panels with a blue accent, under
`:root[data-theme='glass']`.

- In Light the amber darkens (`#965400`) so it reads as text at 5:1 on the paper and still carries `--bg` text on the
  main button.
- `--scrim` (behind the Settings panel) and `--shadow` (under floating panels) are tokens too, lighter in Light.
- The preload sets `data-theme` on `<html>` before the first paint, and main paints the window's ground the same `--bg`
  (`BACKGROUND` in `src/main/settings.ts`, held equal by its test), so neither theme flashes the other. System follows
  the OS live.

Settings: left nav, a `Settings / <section>` header with Close, and cards of rows (label and one line left, control
right). It is a modal over the windows.

## Layout

Left column (Files over Scenes, Settings at its foot) from the header to the window's bottom; the viewer in the middle
and Notes on the right, with the Timeline under both.
