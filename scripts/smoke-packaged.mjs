// Smoke test of the packaged app on Windows or macOS (npm run dist first): fresh home -> the editor opens examples/hello
// with no skill installed -> Install skill in Settings copies it out of the package into both folders; the editor is
// shot in each theme. Usage: npm run smoke:packaged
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
const done = readyEnv() // a temp home WITH the skill
const home = process.env.HOME // ready-env points HOME and USERPROFILE at the same temp home
rmSync(join(home, '.claude'), { recursive: true, force: true }) // now the skill is missing
const userData = mkdtempSync(join(tmpdir(), 'nexclip-pkg-'))
const ok = (cond, what) => console.log(cond ? 'PASS' : 'FAIL', what) || cond || (process.exitCode = 1)

const app = await electron.launch({ executablePath: exe, args: [`--user-data-dir=${userData}`], env: { ...process.env, NEXCLIP_PROJECT: resolve('examples/hello') } })
try {
  const page = await app.firstWindow()
  ok((await app.evaluate(({ app }) => app.isPackaged)), 'runs as the packaged app')
  await page.locator('#export:not([disabled])').waitFor({ timeout: 15_000 })
  ok(true, 'editor opened examples/hello with no skill installed, Export enabled')
  await page.locator('#settings').click()
  await page.locator('#settings-panel nav button[data-section="setup"]').click()
  await page.getByRole('button', { name: 'Install skill' }).click()
  await page.locator('#settings-skill-text', { hasText: 'Installed in' }).waitFor({ timeout: 15_000 })
  for (const dir of ['.claude', '.agents']) ok(existsSync(join(home, dir, 'skills', 'nexclip', 'SKILL.md')), `Install skill copied SKILL.md from the package into ${dir}`)
  await page.keyboard.press('Escape')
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
} finally {
  await app.close()
  rmSync(userData, { recursive: true, force: true })
  done()
}
