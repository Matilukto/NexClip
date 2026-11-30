// Smoke test of the packaged app on Windows or macOS (npm run dist first): fresh home -> Setup shows the skill missing ->
// Install skill copies it out of the package into both folders -> the editor opens examples/hello, shot in each theme.
// Usage: npm run smoke:packaged
// shortcut: Windows and macOS only; Linux CI would need a virtual display.
import { _electron as electron } from '@playwright/test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import readyEnv from './ready-env.mjs'

delete process.env.ELECTRON_RUN_AS_NODE
// electron-builder unpacks to win-unpacked, or mac / mac-arm64 (by the runner's arch) holding the .app
const mac = readdirSync('release').find((d) => /^mac/.test(d))
const exe = resolve(process.platform === 'darwin' ? `release/${mac}/NexClip.app/Contents/MacOS/NexClip` : 'release/win-unpacked/NexClip.exe')
const done = readyEnv() // a temp home WITH the skill in both folders
const home = process.env.HOME // ready-env points HOME and USERPROFILE at the same temp home
for (const dir of ['.claude', '.agents']) rmSync(join(home, dir), { recursive: true, force: true }) // now the skill is missing
const userData = mkdtempSync(join(tmpdir(), 'nexclip-pkg-'))
const ok = (cond, what) => console.log(cond ? 'PASS' : 'FAIL', what) || cond || (process.exitCode = 1)
// The Setup checks run before anything shows, and one ffmpeg run may take 30 s (setup-checks.ts): a runner's first run of
// an ffmpeg it has just installed waits on the virus scanner.
const STARTUP = 45_000
let page

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${userData}`], env: { ...process.env, NEXCLIP_PROJECT: resolve('examples/hello') } })
try {
  page = await app.firstWindow()
  ok((await app.evaluate(({ app }) => app.isPackaged)), 'runs as the packaged app')
  const install = page.getByRole('button', { name: 'Install skill' })
  await install.waitFor({ timeout: STARTUP })
  ok(true, 'Setup shows Install skill on a fresh home')
  await install.click()
  await page.locator('#export:not([disabled])').waitFor({ timeout: STARTUP })
  ok(true, 'editor opened examples/hello, Export enabled')
  for (const dir of ['.claude', '.agents']) ok(existsSync(join(home, dir, 'skills', 'nexclip', 'SKILL.md')), `Install skill copied SKILL.md from the package into ${dir}`)
  mkdirSync('.scratch', { recursive: true })
  for (const theme of ['dark', 'light', 'glass']) {
    // Through Settings, as a user picks it (the page's bridge is taken once, by the app)
    await page.locator('#settings').click()
    await page.locator('#settings-panel nav button[data-section="appearance"]').click()
    await page.locator(`input[name="theme"][value="${theme}"]`).click()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(800) // the panel shrinks shut
    await page.screenshot({ path: `.scratch/packaged-${process.platform}-${theme}.png` })
  }
} catch (e) {
  ok(false, String(e))
  // What the window showed instead: in the log, and as a picture the workflow uploads with the others.
  console.log('Setup window:', await page?.locator('#setup').evaluate((el) => (el.hidden ? 'hidden' : el.innerText), null, { timeout: 5000 }).catch((err) => `unreadable (${err.message})`))
  mkdirSync('.scratch', { recursive: true })
  await page?.screenshot({ path: `.scratch/packaged-${process.platform}-failed.png`, timeout: 5000 }).catch(() => {})
} finally {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  done()
}
