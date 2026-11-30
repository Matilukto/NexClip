import { expect, test } from '@playwright/test'
import { findOnPath, skillFolders, withInstallDirs } from '../main/setup-checks'
import { launch } from './launch'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'

// The Setup window (#89). Every other e2e passes it through scripts/ready-env.mjs (a temp home); these launch with
// their own PATH and home to prove the gate. No agent is looked for.
const SKILL = resolve('skills/nexclip')
const PATH_KEY = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH' // Windows spells it Path
// Off Windows main appends the usual install dirs to PATH: an ffmpeg there is found whatever PATH the launch gets.
const ffmpegAppended = process.platform !== 'win32' && withInstallDirs('', homedir()).split(':').some((d) => existsSync(join(d, 'ffmpeg')))
const FFMPEG_APPENDED = 'main finds the ffmpeg in an install dir it appends to PATH'

// Best effort: Electron's helper processes can hold the profile a moment past close on Windows.
const cleanUp = (root: string) => {
  try {
    rmSync(root, { recursive: true, force: true, maxRetries: 10 })
  } catch {
    // left in %TEMP% for the OS to clear
  }
}

test('with ffmpeg off PATH the Setup window blocks Open folder; Re-check after a fix lets the user in', async () => {
  test.skip(ffmpegAppended, FFMPEG_APPENDED)
  const root = mkdtempSync(join(tmpdir(), 'nexclip-e2e-'))
  try {
    const dir = join(root, 'Alpha')
    mkdirSync(dir)
    writeFileSync(join(dir, 'project.json'), JSON.stringify({ name: 'Alpha', size: { w: 200, h: 200 }, fps: 30, scenes: ['a.html'] }))
    writeFileSync(join(dir, 'a.html'), '<canvas id="c" width="200" height="200"></canvas><script>window.TOTAL = 1; window.renderAt = () => {}</script>')
    const { app, page } = await launch({ project: dir, userData: join(root, 'user'), env: { [PATH_KEY]: '' }, waitForExport: false })
    try {
      const setup = page.getByRole('dialog', { name: /NexClip needs/ })
      await expect(setup).toBeVisible()
      await expect(setup.locator('li[data-check="ffmpeg"]')).toHaveClass(/\bno\b/)
      await expect(setup.locator('li[data-check="ffmpeg"] code')).toBeVisible()
      await expect(setup.locator('li[data-check]')).toHaveCount(3) // ffmpeg, browser, skill: no agent row
      await expect(setup.locator('li[data-check="claude"]')).toHaveCount(0)
      await expect(setup.locator('li[data-check="skill"]')).toHaveClass(/\bok\b/)
      await page.locator('#projects summary').click()
      await expect(page.locator('#open-folder')).toBeDisabled()
      // A drop says why nothing opened.
      await page.evaluate(() => {
        const dt = new DataTransfer()
        dt.items.add(new File(['x'], 'x.txt'))
        window.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true }))
      })
      await expect(page.locator('#setup-status')).toHaveText('Install what is missing first, then drop it again')
      // Main holds the launch Project too: it refuses an open, and no Session file tells an agent a Project is open.
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [filePath] })) as typeof dialog.showOpenDialog
      }, dir)
      // Past the page's gate, then the button as it was.
      await page.locator('#open-folder').evaluate((b: HTMLButtonElement) => ((b.disabled = false), b.click(), (b.disabled = true)))
      await expect(page.locator('#export-status')).toHaveText('Install what the Setup window lists first')
      // Checked after that round trip: a launch open would have written it (async) long before.
      expect(existsSync(join(root, 'user', 'session.json'))).toBe(false)

      // The user installs them: PATH has them again (in main, where the checks run).
      await app.evaluate((_e, path) => void (process.env.PATH = path), process.env.PATH ?? '')
      await setup.getByRole('button', { name: 'Re-check' }).click()
      await expect(setup.locator('li[data-check="ffmpeg"]')).toHaveClass(/\bok\b/)
      // Gone at once, while the window stays a moment saying All set (toBeHidden would pass once the window goes).
      await expect(setup.locator('#setup-status')).toHaveText('All set')
      expect(await setup.locator('#setup-recheck').isVisible()).toBe(false)
      await expect(setup).toBeHidden()
      await expect(page).toHaveTitle('Alpha - NexClip') // the launch Project opens once they pass
      expect(existsSync(join(root, 'user', 'session.json'))).toBe(true)
      await page.locator('#projects summary').click()
      await expect(page.locator('#open-folder')).toBeEnabled()
    } finally {
      await app.close().catch(() => {}) // a failed step leaves no hidden app holding the profile
    }
  } finally {
    cleanUp(root)
  }
})

// Checks the installed copies against the app's own SKILL.md.
const appSkill = () => readFileSync(join(SKILL, 'SKILL.md'), 'utf8')
const copyOf = (folder: string) => (existsSync(join(folder, 'SKILL.md')) ? readFileSync(join(folder, 'SKILL.md'), 'utf8') : null)

test('with ffmpeg missing, Copy Prompt copies its command for any agent to run', async () => {
  test.skip(ffmpegAppended, FFMPEG_APPENDED)
  const root = mkdtempSync(join(tmpdir(), 'nexclip-e2e-'))
  try {
    const { app, page } = await launch({ userData: join(root, 'user'), env: { [PATH_KEY]: '' }, waitForExport: false })
    const had = await app.evaluate(({ clipboard }) => clipboard.readText()) // the user's clipboard, given back after
    try {
      const setup = page.getByRole('dialog', { name: /NexClip needs/ })
      await expect(setup.locator('li[data-check="ffmpeg"]')).toHaveClass(/\bno\b/)
      await app.evaluate(({ clipboard }) => clipboard.writeText(''))
      await setup.getByRole('button', { name: 'Copy Prompt' }).click()
      await expect(page.locator('#toast-text')).toHaveText('Prompt copied')
      const command = await setup.locator('li[data-check="ffmpeg"] code').textContent()
      const prompt = await app.evaluate(({ clipboard }) => clipboard.readText())
      expect(prompt).toContain(`- ffmpeg 4.4+ (ffmpeg is not on PATH. Export encodes the MP4 with it): ${command}\n`)
      expect(prompt).toContain('tell me to press Re-check')
      expect(prompt).not.toContain('Claude')
    } finally {
      await app.evaluate(({ clipboard }, text) => clipboard.writeText(text), had).catch(() => {})
      await app.close().catch(() => {})
    }
  } finally {
    cleanUp(root)
  }
})

test('with nothing installed the Setup window requires the skill, whatever agent there is; one click fills both folders', async () => {
  const ffmpeg = findOnPath('ffmpeg')
  if (!ffmpeg) throw new Error('these tests need ffmpeg on PATH')
  const root = mkdtempSync(join(tmpdir(), 'nexclip-e2e-'))
  const home = join(root, 'home')
  const [claude, agents] = skillFolders(home)
  try {
    const { app, page } = await launch({ userData: join(root, 'user'), env: { [PATH_KEY]: dirname(ffmpeg), USERPROFILE: home, HOME: home }, waitForExport: false })
    try {
      const setup = page.getByRole('dialog', { name: /NexClip needs/ })
      const row = setup.locator('li[data-check="skill"]')
      await expect(row).toHaveClass(/\bno\b/)
      await expect(row).not.toContainText('Optional')
      await expect(setup.locator('li[data-check]')).toHaveCount(3) // no agent is looked for
      expect([copyOf(claude), copyOf(agents)]).toEqual([null, null]) // nothing installed unasked
      await row.getByRole('button', { name: 'Install skill' }).click()
      await expect(setup).toBeHidden()
      expect([copyOf(claude), copyOf(agents)]).toEqual([appSkill(), appSkill()])
      // Removed while NexClip runs: Settings offers it again.
      rmSync(agents, { recursive: true })
      await page.getByRole('button', { name: 'Settings', exact: true }).click()
      const panel = page.getByRole('dialog', { name: 'Settings' })
      await panel.getByRole('navigation').getByRole('button', { name: 'Setup' }).click()
      await expect(panel.locator('#settings-skill-text')).toContainText('Not installed')
      await panel.getByRole('button', { name: 'Install skill' }).click()
      await expect(panel.locator('#settings-skill-text')).toContainText('Installed in')
      await expect(panel.locator('#settings-skill')).toBeHidden()
      expect([copyOf(claude), copyOf(agents)]).toEqual([appSkill(), appSkill()])
    } finally {
      await app.close().catch(() => {})
    }
  } finally {
    cleanUp(root)
  }
})

test('an old copy in one folder asks to be updated: Update names that folder, Cancel keeps it, Update fills both', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nexclip-e2e-'))
  const home = join(root, 'home')
  const [claude, agents] = skillFolders(home)
  const asHome = { userData: join(root, 'user'), env: { USERPROFILE: home, HOME: home }, waitForExport: false }
  try {
    mkdirSync(agents, { recursive: true })
    writeFileSync(join(agents, 'SKILL.md'), 'my own edit')
    const { app, page } = await launch(asHome)
    try {
      const setup = page.getByRole('dialog', { name: /NexClip needs/ })
      const row = setup.locator('li[data-check="skill"]')
      await expect(row).toHaveClass(/\bno\b/)
      // The native box cannot be clicked: answer it with `response` (1 Cancel, 0 Update) and keep what it said.
      const answer = (response: number) =>
        app.evaluate(({ dialog }, response) => {
          const g = globalThis as unknown as { said: string[] }
          g.said ??= []
          dialog.showMessageBox = (async (...args: unknown[]) => (g.said.push((args.at(-1) as { message: string }).message), { response, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox
        }, response)
      const said = () => app.evaluate(() => (globalThis as unknown as { said?: string[] }).said ?? [])
      const update = row.getByRole('button', { name: 'Update skill' })
      await answer(1)
      await update.click()
      await expect.poll(async () => (await said()).length).toBe(1)
      await expect(page.locator('#setup-status')).toHaveText('') // checked again after the Cancel
      expect([copyOf(claude), copyOf(agents)]).toEqual([null, 'my own edit'])
      const [message] = await said()
      expect(message).toContain(`${sep}.agents${sep}`)
      expect(message).not.toContain(`${sep}.claude${sep}`) // only what it replaces
      await answer(0)
      await update.click()
      await expect(setup).toBeHidden()
      expect([copyOf(claude), copyOf(agents)]).toEqual([appSkill(), appSkill()])
      // Once in, in for this run: a reload (a Project switch does one) does not bring the window back, even when a check
      // would fail now.
      writeFileSync(join(agents, 'SKILL.md'), 'my own edit')
      await page.reload()
      await expect(page.locator('.error')).toBeVisible()
      await expect(setup).toBeHidden()
    } finally {
      await app.close().catch(() => {})
    }
  } finally {
    cleanUp(root)
  }
})

test('every check passing shows no Setup window', async () => {
  const root = mkdtempSync(join(tmpdir(), 'nexclip-e2e-'))
  try {
    const home = join(root, 'home')
    for (const folder of skillFolders(home)) cpSync(SKILL, folder, { recursive: true })
    const { app, page } = await launch({ userData: join(root, 'user'), env: { USERPROFILE: home, HOME: home }, waitForExport: false })
    try {
      await expect(page.locator('.error')).toBeVisible() // the No Project state: past the gate
      await expect(page.locator('#setup')).toBeHidden()
    } finally {
      await app.close().catch(() => {})
    }
  } finally {
    cleanUp(root)
  }
})
