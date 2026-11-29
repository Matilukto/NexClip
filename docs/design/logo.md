# NexClip logo

The owner's design: a rounded play triangle cut by an N-shaped path, filled with a teal to purple gradient, on a navy
tile. Colours: `--logo-a` `#25b3cb`, `--logo-b` `#4c519c`, `--logo-ground` `#10133d`. The gradient and these colours
belong to the logo only; the interface keeps `look.md`. The wordmark beside it is "Nex**Clip**" in Archivo Black.

## Files

| File | What |
|---|---|
| `resources/logo/nexclip-mark.svg` | The mark on its navy tile. The app icon is drawn from this |
| `resources/logo/nexclip-logo.svg` | Mark (no tile) + wordmark, for dark grounds. The wordmark is live text in Archivo Black: without the font installed it falls back to a black-weight sans |
| `resources/logo/nexclip-{16..512}.png`, `nexclip.ico` | Rendered by `node scripts/render-icons.mjs` (Playwright Chromium). The .ico packs 16-256 as PNG entries. Rerun it after editing the mark SVG and commit what it writes |
| `src/renderer/index.html` header | The mark inline (no tile). The heading's accessible name stays "NexClip" |
| `src/main/index.ts` | BrowserWindow `icon`: `nexclip.ico` on Windows, `nexclip-256.png` elsewhere |

The mark's path data lives in three places (mark SVG, logo SVG, header). Edit all three together:
`src/renderer/logo.test.ts` fails when they differ or when an SVG uses a colour that is not in `tokens.css`.

**PNG or .ico on Windows:** BrowserWindow accepts a PNG and the taskbar shows it, but Windows then gets the 256 px
image for both its small and big icon and shrinks it at draw time. With the .ico it gets the image at the system's own
sizes. `src/e2e/logo.e2e.ts` asserts the small one is the system's size.
