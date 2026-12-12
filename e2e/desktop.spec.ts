import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

test('桌面啟動、建立專案、儲存、重開與備份', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'javis-e2e-'))
  const data = join(dir, 'data')
  const executablePath = process.env.JAVIS_EXECUTABLE
  const errors: string[] = []
  try {
    for (const restart of [false, true]) {
      const app = await electron.launch({
        executablePath,
        args: [...(executablePath ? [] : [resolve('.')]), '--user-data-dir=' + join(dir, 'profile')],
        env: { ...process.env, PJ_DATA: data, PJ_CONF: dir, PJ_STORAGE: 'sqlite' }
      })
      try {
        const page = await app.firstWindow()
        page.on('pageerror', error => { console.error(error.message); errors.push(error.message) })
        page.on('console', message => { if (message.type() === 'error') console.error(message.text()) })
        await page.waitForFunction(() => !!(window as any).javis)
        const info = await page.evaluate(() => (window as any).javis.info())
        expect(info.dataDir).toBe(data)
        const request = page.request
        const api = new URL('/api/', page.url()).href
        const backup = await (await request.get(api + 'backup')).json()
        expect(backup.storage.mode).toBe('sqlite')
        if (!restart) {
          await expect(page.locator('#stat')).toContainText('已連線')
          await page.locator('#hSw [data-hm="teach"]').click()
          await expect(page.locator('#home h1')).toHaveText('教學')
          await page.locator('#hSw [data-hm="research"]').click()
          await page.locator('#newProj').click()
          await page.locator('#p-name').fill('桌面驗證')
          await page.locator('#pf button[type=submit]').click()
          await page.locator('[data-add="data"]').click()
        }
        const projects = await (await request.get(api + 'projects')).json()
        const project = projects.find((p: { name: string }) => p.name === '桌面驗證')
        expect(project).toBeTruthy()
        const tab = project.tabs[0].id
        const url = api + 'projects/' + project.id
        await expect.poll(async () => (await (await request.get(url)).json()).tabs[tab]?.nodes.length).toBe(1)
        if (!restart) {
          for (const view of ['papers', 'submit', 'ms']) {
            await page.locator('[data-tab="@' + view + '"]').click()
            await expect(page.locator('#shelf')).toHaveAttribute('data-v', view)
          }
          await page.locator('[data-tab="' + tab + '"]').click()
          await expect(page.locator('[data-add="data"]')).toBeVisible()
          const target = join(dir, 'backup')
          const result = await request.post(api + 'backup/set', { data: { dir: target, enabled: true } })
          expect(result.ok()).toBeTruthy()
          const history = await (await request.get(api + 'backup/history/' + project.id)).json()
          const snapshot = JSON.parse(readFileSync(join(target, history.folder, history.files[0].file), 'utf8'))
          expect(snapshot.tabs[tab].nodes).toHaveLength(1)
        }
        expect(errors).toEqual([])
      } finally { await app.close() }
    }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
