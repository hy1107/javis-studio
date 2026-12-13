import { test, expect, _electron as electron } from '@playwright/test'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PDFDocument } from 'pdf-lib'

async function createSamplePdf(title: string, author: string) {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.setAuthor(author)
  doc.addPage()
  doc.addPage()
  return Buffer.from(await doc.save())
}

function launchDesktop(dir: string, data: string) {
  const executablePath = process.env.JAVIS_EXECUTABLE
  return electron.launch({
    executablePath,
    args: [...(executablePath ? [] : [resolve('.')]), '--user-data-dir=' + join(dir, 'profile')],
    env: { ...process.env, PJ_DATA: data, PJ_CONF: dir, PJ_STORAGE: 'sqlite' }
  })
}

test('桌面啟動、建立專案、儲存、重開與備份', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'javis-e2e-'))
  const data = join(dir, 'data')
  const errors: string[] = []
  try {
    for (const restart of [false, true]) {
      const app = await launchDesktop(dir, data)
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

test('桌面核心流程：PDF 閱讀註記、書櫃、教材、稿件版本、點子、垃圾桶還原與備份', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'javis-e2e-full-'))
  const data = join(dir, 'data')
  const errors: string[] = []
  const paperPdf = await createSamplePdf('Distributed Consistency', 'Alice Smith')
  const bookPdf = await createSamplePdf('Designing Data Systems', 'Martin Kleppmann')

  try {
    const app = await launchDesktop(dir, data)
    let restoredPid = ''
    try {
      const page = await app.firstWindow()
      page.on('pageerror', error => { console.error(error.message); errors.push(error.message) })
      page.on('console', message => { if (message.type() === 'error') console.error(message.text()) })
      await page.waitForFunction(() => !!(window as any).javis)
      const request = page.request
      const api = new URL('/api/', page.url()).href
      await expect(page.locator('#stat')).toContainText('已連線')

      // 1. 建立研究專案並切換至研究頁
      await page.locator('#hSw [data-hm="research"]').click()
      await page.locator('#newProj').click()
      await page.locator('#p-name').fill('全流程專案')
      await page.locator('#pf button[type=submit]').click()
      await expect(page.locator('[data-add="data"]')).toBeVisible()

      const projects = await (await request.get(api + 'projects')).json()
      const project = projects.find((p: { name: string }) => p.name === '全流程專案')
      expect(project).toBeTruthy()
      const pid = project.id

      // 2. 上傳 PDF、寫入閱讀狀態與劃線註記，並確認論文頁顯示
      const putRef = await request.put(`${api}projects/${pid}/refs/r1`, {
        data: { id: 'r1', key: 'smith2026', title: 'Distributed Consistency', authors: 'Alice Smith', year: '2026' }
      })
      expect(putRef.ok()).toBeTruthy()
      const uploadPdf = await request.post(`${api}projects/${pid}/papers/r1/pdf?name=paper.pdf`, {
        headers: { 'Content-Type': 'application/pdf' },
        data: paperPdf
      })
      expect(uploadPdf.ok()).toBeTruthy()
      expect((await uploadPdf.json()).pages).toBe(2)

      const putState = await request.put(`${api}projects/${pid}/papers/r1/state`, {
        data: { status: 'reading', lastPage: 2 }
      })
      expect(putState.ok()).toBeTruthy()
      const putNotes = await request.put(`${api}projects/${pid}/papers/r1/notes`, {
        data: { highlights: [{ id: 'h1', page: 1, text: 'Key invariant', note: '重要假設' }] }
      })
      expect(putNotes.ok()).toBeTruthy()
      const paperDetail = await (await request.get(`${api}projects/${pid}/papers/r1`)).json()
      expect(paperDetail.status).toBe('reading')
      expect(paperDetail.notes.highlights).toHaveLength(1)

      await page.reload()
      await page.locator('#hSw [data-hm="research"]').click()
      await page.locator(`.pc[data-open="${pid}"]`).click()
      await page.locator('[data-tab="@papers"]').click()
      await expect(page.locator('#shelf')).toContainText('Distributed Consistency')

      // 3. 稿件頁（React）：建立稿件、新增版本與待改事項
      await page.locator('[data-tab="@ms"]').click()
      await page.locator('[data-ms="doc-new"]').click()
      await page.locator('#dfT').fill('期刊投稿版')
      await page.locator('#dfGo').click()
      await expect(page.locator('.mschip.on')).toHaveText('期刊投稿版')

      await page.locator('[data-ms="ver-new"]').click()
      await page.locator('#vfN').fill('初稿')
      await page.locator('#vfT').fill('完成實驗章節')
      await page.locator('#vfGo').click()
      await expect(page.locator('.msv')).toContainText('初稿')
      await expect.poll(async () => (await (await request.get(`${api}projects/${pid}/ms`)).json()).versions.length).toBe(1)

      // 4. 書櫃：新增電子書、寫入概念卡並引用到專案
      const addBook = await request.post(`${api}books/add?name=systems.pdf`, {
        headers: { 'Content-Type': 'application/pdf' },
        data: bookPdf
      })
      expect(addBook.ok()).toBeTruthy()
      const book = await addBook.json()
      const putStudy = await request.put(`${api}books/${book.rid}/study`, {
        data: { cards: [{ id: 'c1', front: 'Linearizability', back: 'Strongest single-object consistency' }] }
      })
      expect(putStudy.ok()).toBeTruthy()
      const citeBook = await request.post(`${api}books/${book.rid}/cite`, { data: { pid } })
      expect(citeBook.ok()).toBeTruthy()

      // 5. 教學與教材：建立學期、課程並上傳教材檔案
      const putTeach = await request.put(`${api}teaching`, {
        data: {
          schools: [{ id: 'sc1', name: '資訊系', color: '#5c7c65' }],
          terms: [{ id: 'tm1', name: '115-1' }],
          courses: [{
            id: 'c1', term: 'tm1', school: 'sc1', name: '分散式系統', day: 2, start: '09:00', end: '12:00',
            weeks: { 1: { topic: '導論' } },
            mats: [{ id: 'm1', cid: 'c1', kind: 'file', type: 'pdf', title: '第一週投影片', file: { name: 'w1.pdf', ext: 'pdf', size: paperPdf.length } }]
          }],
          events: []
        }
      })
      expect(putTeach.ok()).toBeTruthy()
      const uploadMat = await request.post(`${api}teaching/files/c1/m1?ext=pdf`, {
        headers: { 'Content-Type': 'application/pdf' },
        data: paperPdf
      })
      expect(uploadMat.ok()).toBeTruthy()

      // 6. 回到首頁：驗證 React 點子看板、書櫃、專案卡片與教學頁
      await page.locator('#homeBtn').click()
      await page.locator('#hSw [data-hm="research"]').click()
      await expect(page.locator('#bkSec')).toContainText('Designing Data Systems')
      await page.locator('#idQ').fill('分散式一致性新架構')
      await page.locator('#idQ').press('Enter')
      await expect(page.locator('.idc[data-idea]').first()).toContainText('分散式一致性新架構')
      await page.locator('.idc[data-idea]').first().click()
      await expect(page.locator('#iT')).toHaveValue('分散式一致性新架構')
      await expect.poll(async () => {
        const data = await (await request.get(`${api}ideas`)).json()
        return data.ideas.some((i: { title: string }) => i.title === '分散式一致性新架構')
      }).toBe(true)
      await page.locator('[data-ia="back"]').click()

      await page.reload()
      await page.locator('#hSw [data-hm="teach"]').click()
      await expect(page.locator('#home')).toContainText('分散式系統')

      // 7. 備份驗證
      const backupDir = join(dir, 'backup')
      expect((await request.post(`${api}backup/set`, { data: { dir: backupDir, enabled: true } })).ok()).toBeTruthy()
      const history = await (await request.get(`${api}backup/history/${pid}`)).json()
      expect(history.files.length).toBeGreaterThan(0)

      // 8. 垃圾桶刪除與從 React UI 救回專案
      expect((await request.delete(`${api}projects/${pid}`)).ok()).toBeTruthy()
      await page.locator('#hSw [data-hm="research"]').click()
      await page.reload()
      await page.locator('#hSw [data-hm="research"]').click()
      const untrashBtn = page.locator('[data-untrash]').first()
      await expect(untrashBtn).toBeVisible()
      await untrashBtn.click()
      await expect.poll(async () => {
        const list = await (await request.get(api + 'projects')).json()
        const found = list.find((p: { name: string }) => p.name === '全流程專案')
        if (found) restoredPid = found.id
        return !!found
      }).toBe(true)
      expect(errors).toEqual([])
    } finally { await app.close() }

    // 9. 重啟 Electron 確認還原後的專案、稿件、書櫃與點子皆完整保留
    const reopened = await launchDesktop(dir, data)
    try {
      const page = await reopened.firstWindow()
      page.on('pageerror', error => { console.error(error.message); errors.push(error.message) })
      await page.waitForFunction(() => !!(window as any).javis)
      const request = page.request
      const api = new URL('/api/', page.url()).href
      const restored = await (await request.get(`${api}projects/${restoredPid}`)).json()
      expect(restored.meta.name).toBe('全流程專案')
      expect(Object.keys(restored.refs).length).toBeGreaterThanOrEqual(2)
      const ms = await (await request.get(`${api}projects/${restoredPid}/ms`)).json()
      expect(ms.docs[0].title).toBe('期刊投稿版')
      expect(ms.versions[0].name).toBe('初稿')
      const ideas = await (await request.get(`${api}ideas`)).json()
      expect(ideas.ideas.some((i: { title: string }) => i.title === '分散式一致性新架構')).toBe(true)
      expect(errors).toEqual([])
    } finally { await reopened.close() }
  } finally { rmSync(dir, { recursive: true, force: true }) }
})
