import { expect, test, type Page } from '@playwright/test'
import { formatDate, fresh, futureDates, iso, localDate, offsetDate } from '../src/data/model'

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const card = (page: Page, name: string) => page.locator('.task-card').filter({ has: button(page, name) })

async function swipeTo(page: Page, tab: '今日' | '明日以降' | '将来', source = page.locator('main')) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await source.evaluate((target, to) => {
    const pages = ['今日', '明日以降', '将来']
    const right = pages.indexOf(to) < pages.indexOf(document.querySelector('main h1')!.textContent!)
    for (const [type, x] of [['touchstart', right ? 70 : 270], ['touchmove', right ? 190 : 180],
      ['touchend', right ? 300 : 70]] as const) {
      const point = { identifier: 1, clientX: x, clientY: 180 }
      const event = new Event(type, { bubbles: true, cancelable: true })
      Object.defineProperties(event, {
        touches: { value: type === 'touchend' ? [] : [point] },
        changedTouches: { value: [point] },
      })
      target.dispatchEvent(event)
    }
  }, tab)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(tab)
  await page.locator('.today-content, .future-content').evaluate(element =>
    Promise.all(element.getAnimations().map(animation => animation.finished)))
}

async function add(page: Page, title: string) {
  await button(page, 'タスクを追加').click()
  const sheet = page.getByRole('dialog', { name: 'タスクを追加' })
  await sheet.getByLabel('タスク名').fill(title)
  await sheet.getByRole('button', { name: '追加', exact: true }).click()
  await expect(sheet).toBeHidden()
}

test('mobile lifecycle, autosave, dates, reload and offline startup', async ({ page, context }) => {
  await page.goto('/')
  await expect(page.getByText('今日のタスクはありません')).toBeVisible()
  const original = '折り返して表示する長いタスク名'.repeat(10)
  await add(page, original)
  await expect(card(page, original)).toBeVisible()
  await expect(card(page, original).locator('.task-meta')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)

  await button(page, original).click()
  const detail = page.getByRole('dialog', { name: 'タスクの詳細' })
  await expect(detail.getByLabel('メモ')).toBeVisible()
  await expect(detail.getByLabel('メモ')).toHaveValue('')
  await expect(detail.getByLabel('新しい項目')).toBeVisible()
  await expect(detail.locator('.detail-meta')).not.toContainText('グループなし')
  await expect(detail.locator('input:focus, textarea:focus')).toHaveCount(0)
  await detail.getByLabel('メモ').fill('自動保存するメモ')
  await detail.getByLabel('タスク名').fill('買い物')
  await detail.getByLabel('新しい項目').fill('牛乳')
  await detail.getByRole('button', { name: 'チェック項目を追加' }).click()
  await detail.getByRole('checkbox', { name: '牛乳' }).check()
  await detail.locator('.detail-meta button').first().click()
  await page.getByRole('dialog', { name: '予定日を選択' }).getByRole('button', { name: '明日', exact: true }).click()
  await expect(card(page, original)).toHaveCount(1)
  const grip = (await detail.locator('.sheet-grip').boundingBox())!
  const touch = await context.newCDPSession(page)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: grip.x + grip.width / 2, y: grip.y + 15 }],
  })
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [{ x: grip.x + grip.width / 2, y: grip.y + 110 }],
  })
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  await expect(detail).toBeHidden()
  await expect(button(page, '買い物')).toHaveCount(0)
  await swipeTo(page, '明日以降')
  await expect(card(page, '買い物')).not.toContainText('1/1')

  await button(page, '買い物').click()
  await expect(detail.getByLabel('メモ')).toHaveValue('自動保存するメモ')
  await detail.locator('.detail-meta button').first().click()
  await page.getByRole('dialog', { name: '予定日を選択' }).getByRole('button', { name: formatDate(localDate()), exact: true }).click()
  await detail.getByRole('button', { name: 'シートを閉じる' }).click()
  await expect(button(page, '買い物')).toHaveCount(0)
  await swipeTo(page, '今日')
  await card(page, '買い物').getByRole('button', { name: '完了にする' }).click()
  await page.getByText('完了済み（2件）').click()
  await button(page, '買い物').click()
  await expect(page.getByLabel('タスク名')).not.toBeEditable()
  await button(page, 'シートを閉じる').click()
  await page.locator('.history-row').filter({ has: button(page, '買い物') }).getByText('戻す').click()
  await card(page, '買い物').getByRole('button', { name: '削除', exact: true }).click()
  await button(page, '元に戻す').click()
  await expect(page.locator('.toast')).toHaveCount(0)
  await expect(card(page, '買い物')).toBeVisible()

  await page.evaluate(async () => { await navigator.serviceWorker.ready })
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true)
  await context.setOffline(true)
  await page.reload()
  await expect(card(page, '買い物')).toBeVisible()
})

test('future headings list every date and allow quick-add with an editable, required date', async ({ page }) => {
  const dates = futureDates(localDate())
  await page.goto('/')
  await expect(page.locator('nav > button')).toHaveText(['今日', '明日以降', '将来'])
  await expect(page.locator('main').getByRole('button', { name: /^(今日|明日以降|カレンダー)$/ })).toHaveCount(0)
  await expect(button(page, 'カレンダー')).toHaveCount(0)
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('今日')
  await expect(button(page, 'タスクを追加')).toBeVisible()
  await swipeTo(page, '明日以降')
  await expect(button(page, 'タスクを追加')).toHaveCount(0)
  await expect(page.locator('.page-title span')).toHaveCount(0)
  await expect(page.locator('.date-section')).toHaveCount(dates.length)
  expect(await page.locator('.date-section').evaluateAll(rows => rows.map(row => row.getAttribute('data-date')))).toEqual(dates)
  const section = (date: string) => page.locator(`[data-date="${date}"]`)
  await expect(section(dates[0]).locator('.task-list')).toHaveCount(0)
  await section(dates[0]).locator('h2 button').click()
  const dialog = page.getByRole('dialog', { name: 'タスクを追加' })
  await expect(dialog.getByLabel('予定日')).toHaveValue(dates[0])
  await dialog.getByLabel('予定日').fill(dates[1])
  await dialog.getByLabel('タスク名').fill('日付から追加')
  await dialog.getByRole('button', { name: '追加' }).click()
  await expect(section(dates[1]).getByText('日付から追加')).toBeVisible()
  await expect(section(dates[0]).locator('.task-card')).toHaveCount(0)
  await expect(page.locator('.group-heading, .task-meta')).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  await section(dates[0]).locator('h2 button').click()
  await dialog.getByLabel('予定日').fill('')
  await dialog.getByLabel('タスク名').fill('日付が必要')
  await dialog.getByRole('button', { name: '追加' }).click()
  await expect(dialog).toBeVisible()
  expect(await dialog.getByLabel('予定日').evaluate((input: HTMLInputElement) => input.validity.valueMissing)).toBe(true)
})

test('tomorrow moves once, survives restart, and does not pull later tasks at midnight', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-23T23:58:00+09:00') })
  await page.goto('/')
  await add(page, '今日の既存タスク')
  await swipeTo(page, '明日以降')
  const section = (date: string) => page.locator('[data-date="' + date + '"]')
  const dialog = page.getByRole('dialog', { name: 'タスクを追加' })
  async function addOn(date: string, name: string) {
    await section(date).locator('h2 button').click()
    await dialog.getByLabel('タスク名').fill(name)
    await dialog.getByRole('button', { name: '追加', exact: true }).click()
    await expect(dialog).toBeHidden()
  }
  for (let index = 1; index <= 5; index++) await addOn('2026-11-24', '移動対象' + index)
  await addOn('2026-11-25', '明後日の予定')
  const move = button(page, '今日へ移動')
  await expect(move).toHaveCount(1)
  await move.evaluate((element: HTMLButtonElement) => { element.click(); element.click() })
  await expect(button(page, '移動済み')).toBeDisabled()
  await expect(section('2026-11-24').locator('.task-name')).toHaveCount(0)
  await addOn('2026-11-24', '後から追加した翌日予定')
  await page.reload()
  await expect(page.locator('.task-name')).toHaveCount(6)
  await swipeTo(page, '明日以降')
  await expect(button(page, '移動済み')).toBeDisabled()
  await expect(section('2026-11-24').locator('.task-name')).toHaveText('後から追加した翌日予定')
  await page.clock.fastForward(121_000)
  await expect(section('2026-11-25').locator('.task-name')).toHaveText('明後日の予定')
  await expect(page.locator('.page-title .move-tomorrow')).toBeEnabled()
  await swipeTo(page, '今日')
  await expect(page.locator('.task-name')).toHaveCount(7)
  await expect(button(page, '明後日の予定')).toHaveCount(0)
  await button(page, '移動対象1').click()
  await expect(page.locator('.detail-meta button').first()).toHaveText(formatDate('2026-11-24'))
})

test('future date range updates across midnight without reopening the app', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-11-30T23:59:50+09:00') })
  await page.goto('/')
  await swipeTo(page, '明日以降')
  await expect(page.locator('.date-section').first()).toHaveAttribute('data-date', '2026-12-01')
  await expect(page.locator('.date-section').last()).toHaveAttribute('data-date', '2026-12-31')
  await page.clock.fastForward(31_000)
  await expect(page.locator('.date-section').first()).toHaveAttribute('data-date', '2026-12-02')
  await expect(page.locator('.date-section').last()).toHaveAttribute('data-date', '2027-01-31')
})

test('completed rows move to trash without a notification at a narrow iPhone width', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 675 })
  await page.goto('/')
  const name = '長い完了済みタスク名'.repeat(8)
  await add(page, name)
  await card(page, name).getByRole('button', { name: '完了にする' }).click()
  await page.getByText('完了済み（1件）').tap()
  const row = page.locator('.today-completed .history-row')
  await expect(row.getByRole('button')).toHaveText([name + localDate(), '戻す', '削除'])
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  const restore = (await row.getByRole('button', { name: '戻す' }).boundingBox())!
  const remove = (await row.getByRole('button', { name: '削除' }).boundingBox())!
  expect(restore.x + restore.width).toBeLessThan(remove.x)

  await row.getByRole('button', { name: '削除' }).tap()
  await expect(row).toHaveCount(0)
  await expect(page.locator('.toast')).toHaveCount(0)
  await button(page, '設定').tap()
  const settings = page.getByRole('dialog', { name: '設定' })
  await settings.getByText('ゴミ箱（1件）').tap()
  const trash = settings.locator('.history-row').filter({ has: page.locator('.trash-name', { hasText: name }) })
  await trash.getByRole('button', { name: '戻す' }).tap()
  await expect(trash).toHaveCount(0)
  await settings.getByRole('button', { name: 'シートを閉じる' }).tap()
  await expect(row.getByRole('button', { name })).toBeVisible()
  await row.getByRole('button', { name: '戻す' }).tap()
  await expect(card(page, name)).toBeVisible()
})

test('unfinished deletion offers undo for exactly two seconds and still supports trash recovery', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 1000 })
  await page.clock.install({ time: new Date('2026-11-20T12:00:00+09:00') })
  await page.clock.pauseAt(new Date('2026-11-20T12:00:01+09:00'))
  await page.goto('/')
  await add(page, '未完了')
  await add(page, '完了させる')
  await card(page, '完了させる').getByRole('button', { name: '完了にする' }).tap()
  await page.clock.runFor(220)
  await page.getByText('完了済み（1件）').tap()
  const row = page.locator('.today-completed .history-row')

  const remove = card(page, '未完了').getByRole('button', { name: '削除' })
  await remove.tap()
  const undo = button(page, '元に戻す')
  await expect(page.locator('.toast')).toContainText('削除しました')
  await page.clock.runFor(800)
  await row.getByRole('button', { name: '削除' }).tap()
  await expect(row).toHaveCount(0)
  await page.clock.runFor(1199)
  await expect(undo).toBeVisible()
  await page.clock.runFor(1)
  await expect(page.locator('.toast')).toHaveCount(0)

  await button(page, '設定').tap()
  const settings = page.getByRole('dialog', { name: '設定' })
  await settings.getByText('ゴミ箱（2件）').tap()
  await settings.locator('.history-row').filter({ hasText: '未完了' }).getByRole('button', { name: '戻す' }).tap()
  await settings.getByRole('button', { name: 'シートを閉じる' }).tap()
  await expect(card(page, '未完了')).toBeVisible()
  await remove.tap()
  await undo.tap()
  await page.clock.runFor(220)
  await expect(card(page, '未完了')).toBeVisible()
  await expect(page.locator('.toast')).toHaveCount(0)
})

test('new Today tasks lead the unified list', async ({ page }) => {
  await page.goto('/')
  for (const title of ['一', '二', '三']) await add(page, title)
  await add(page, '既存の仕事')
  await add(page, '新しい仕事')
  await page.reload()
  await expect(page.locator('.task-name')).toHaveText(['新しい仕事', '既存の仕事', '三', '二', '一'])
})

async function overshoot(page: Page, source: string, edge: string, side: 'before' | 'after') {
  await expect(page.locator('.floating-card')).toHaveCount(0)
  const from = (await card(page, source).boundingBox())!
  const x = from.x + from.width / 2
  await page.mouse.move(x, from.y + 20)
  await page.mouse.down()
  await expect(page.locator('.floating-card')).toBeVisible()
  await page.mouse.move(3, side === 'before' ? 2 : page.viewportSize()!.height - 2)
  await expect(page.locator('.drag-slot').filter({ has: button(page, edge) })
    .locator('.target-' + side + ' .drop-line')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('.floating-card')).toHaveCount(0)
}

test('dragging beyond both ends of Today preserves manual order across editing and reload', async ({ page }) => {
  await page.goto('/')
  await add(page, '先に追加')
  await add(page, '後で追加')
  const names = page.locator('main .drag-slot .task-name')
  await expect(names).toHaveText(['後で追加', '先に追加'])
  const star = card(page, '先に追加').getByRole('button', { name: '重要' })
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await star.tap()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(card(page, '先に追加')).toHaveClass(/important/)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(names).toHaveText(['後で追加', '先に追加'])
  await overshoot(page, '先に追加', '後で追加', 'before')
  await expect(names).toHaveText(['先に追加', '後で追加'])
  await overshoot(page, '先に追加', '後で追加', 'after')
  await expect(names).toHaveText(['後で追加', '先に追加'])
  await page.reload()
  await expect(names).toHaveText(['後で追加', '先に追加'])
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await star.tap()
  await expect(star).toHaveAttribute('aria-pressed', 'false')
  await expect(names).toHaveText(['後で追加', '先に追加'])
  await overshoot(page, '先に追加', '後で追加', 'before')
  await expect(names).toHaveText(['先に追加', '後で追加'])
  await overshoot(page, '先に追加', '後で追加', 'after')
  await expect(names).toHaveText(['後で追加', '先に追加'])
  await button(page, '先に追加').tap()
  await page.getByLabel('メモ').fill('位置はそのまま')
  await button(page, 'シートを閉じる').tap()
  await expect(names).toHaveText(['後で追加', '先に追加'])
})

test('date shortcuts stay in the detail sheet and follow the new date across New Year in Japan', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-30T15:01:00Z') })
  await page.setViewportSize({ width: 320, height: 850 })
  await page.goto('/')
  await add(page, '年始の予定')
  await button(page, '年始の予定').click()
  const detail = page.getByRole('dialog', { name: 'タスクの詳細' })
  await detail.getByLabel('メモ').fill('残すメモ')
  const shortcuts = detail.locator('.detail-meta button')
  await expect(shortcuts).toHaveText([formatDate('2026-12-31'), '明日', '将来'])
  await detail.getByRole('button', { name: '明日', exact: true }).click()
  await expect(shortcuts).toHaveText([formatDate('2027-01-01'), '今日', '将来'])
  await detail.getByRole('button', { name: '将来', exact: true }).click()
  await expect(shortcuts).toHaveText(['実施日を決める', '今日'])
  await detail.getByRole('button', { name: '今日', exact: true }).click()
  await expect(shortcuts).toHaveText([formatDate('2026-12-31'), '明日', '将来'])
  await expect(detail.getByLabel('メモ')).toHaveValue('残すメモ')
  await detail.getByRole('button', { name: '明日', exact: true }).click()
  await expect(shortcuts).toHaveText([formatDate('2027-01-01'), '今日', '将来'])
  await detail.getByRole('button', { name: 'シートを閉じる' }).click()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('今日')
  await expect(card(page, '年始の予定')).toHaveCount(0)
  await page.reload()
  await page.getByRole('navigation').getByRole('button', { name: '明日以降' }).click()
  await expect(page.locator('[data-date="2026-12-31"]')).toHaveCount(0)
  const tomorrow = page.locator('[data-date="2027-01-01"]')
  await expect(tomorrow.locator('.move-tomorrow')).toHaveCount(0)
  const heading = (await page.locator('.page-title h1').boundingBox())!
  const move = (await page.locator('.page-title .move-tomorrow').boundingBox())!
  expect(move.x).toBeGreaterThan(heading.x + heading.width)
  expect(Math.abs(move.y + move.height / 2 - heading.y - heading.height / 2)).toBeLessThan(1)
  await expect(tomorrow.getByRole('button', { name: '年始の予定' })).toHaveCount(1)
})

test('native swipes switch screens, preserve scroll, and leave sheets and edge gestures alone', async ({ page, context }) => {
  await page.goto('/')
  await add(page, '触れたカード')
  const touch = await context.newCDPSession(page)
  async function swipe(x: number, y: number, dx: number, dy: number) {
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const fraction of [.2, .45, .75, 1]) {
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove', touchPoints: [{ x: x + dx * fraction, y: y + dy * fraction }],
      })
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  const heading = page.getByRole('heading', { level: 1 })
  const bounds = (await card(page, '触れたカード').boundingBox())!
  await swipe(310, bounds.y + 25, -220, 0)
  await expect(heading).toHaveText('明日以降')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await swipe(300, 450, -220, 0)
  await expect(heading).toHaveText('将来')
  await swipe(300, 450, -220, 0)
  await expect(heading).toHaveText('将来')
  await swipe(75, 420, 240, 0)
  await expect(heading).toHaveText('明日以降')
  const pane = (await page.locator('.page-scroll').boundingBox())!
  await swipe(150, pane.y + pane.height * .85, 0, -pane.height * .5)
  await expect.poll(() => page.locator('.page-scroll').evaluate(el => el.scrollTop)).toBeGreaterThan(0)
  const y = await page.locator('.page-scroll').evaluate(el => el.scrollTop)
  await swipe(8, 420, 230, 0)
  await expect(heading).toHaveText('明日以降')
  await swipe(75, 420, 240, 0)
  await expect(heading).toHaveText('今日')
  await expect(card(page, '触れたカード')).toBeVisible()
  await swipe(75, 310, 240, 0)
  await expect(heading).toHaveText('今日')
  await page.locator('.today-content').evaluate(element =>
    Promise.all(element.getAnimations().map(animation => animation.finished)))
  await button(page, '触れたカード').click()
  const dialog = page.getByRole('dialog', { name: 'タスクの詳細' })
  const sheet = (await dialog.boundingBox())!
  await swipe(310, sheet.y + 80, -210, 0)
  await expect(dialog).toBeVisible()
  await expect(heading).toHaveText('今日')
  await button(page, 'シートを閉じる').tap()
  await swipe(310, 200, -240, 0)
  await expect(heading).toHaveText('明日以降')
  await expect.poll(() => page.locator('.page-scroll').evaluate(el => el.scrollTop)).toBeGreaterThanOrEqual(y)
})

test('someday tasks move both ways, persist, can be reordered, and restore after completion or deletion', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 850 })
  await page.goto('/')
  await add(page, 'いつか学ぶ')
  await button(page, 'いつか学ぶ').click()
  const detail = page.getByRole('dialog', { name: 'タスクの詳細' })
  await detail.getByLabel('メモ').fill('元のメモ')
  await detail.getByLabel('新しい項目').fill('本を読む')
  await detail.getByRole('button', { name: 'チェック項目を追加' }).click()
  await detail.getByRole('checkbox', { name: '本を読む' }).check()
  await detail.locator('.detail-meta button').first().click()
  const picker = page.getByRole('dialog', { name: '予定日を選択' })
  await picker.getByRole('button', { name: '将来', exact: true }).click()
  await button(page, 'シートを閉じる').click()
  await expect(card(page, 'いつか学ぶ')).toHaveCount(0)
  const nav = page.getByRole('navigation', { name: 'ページ切り替え' })
  await nav.getByRole('button', { name: '将来' }).click()
  await expect(nav.getByRole('button', { name: '将来' })).toHaveAttribute('aria-current', 'page')
  await expect(card(page, 'いつか学ぶ').getByRole('button', { name: '重要' })).toHaveCount(0)
  const fab = (await button(page, 'タスクを追加').boundingBox())!
  expect(fab.y).toBeGreaterThanOrEqual((await nav.boundingBox())!.y)
  expect(fab.y + fab.height).toBeLessThanOrEqual(850)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  await add(page, '新しい目標')
  const names = page.locator('main .drag-slot .task-name')
  await expect(names).toHaveText(['新しい目標', 'いつか学ぶ'])

  await overshoot(page, '新しい目標', 'いつか学ぶ', 'after')
  await expect(names).toHaveText(['いつか学ぶ', '新しい目標'])
  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('今日')
  await nav.getByRole('button', { name: '将来' }).click()
  await expect(names).toHaveText(['いつか学ぶ', '新しい目標'])

  await card(page, '新しい目標').getByRole('button', { name: '削除' }).click()
  await button(page, '元に戻す').click()
  await expect(page.locator('.toast')).toHaveCount(0)
  await expect(names).toHaveText(['いつか学ぶ', '新しい目標'])
  await card(page, '新しい目標').getByRole('button', { name: '完了にする' }).click()
  await nav.getByRole('button', { name: '今日' }).click()
  await page.getByText('完了済み（2件）').click()
  await page.locator('.history-row').filter({ has: button(page, '新しい目標') }).getByText('戻す').click()
  await nav.getByRole('button', { name: '将来' }).click()
  await expect(names).toHaveText(['いつか学ぶ', '新しい目標'])

  await button(page, 'いつか学ぶ').click()
  await expect(nav).toHaveCount(0)
  await expect(detail.getByLabel('メモ')).toHaveValue('元のメモ')
  await expect(detail.locator('.done-items')).toContainText('本を読む')
  await expect(detail.getByRole('button', { name: /重要/ })).toHaveCount(0)
  await detail.getByRole('button', { name: '実施日を決める' }).click()
  await picker.getByRole('button', { name: '前の月' }).click()
  await expect(picker.locator('.calendar-grid button:not(:disabled)')).toHaveCount(0)
  await page.locator('.popover-backdrop').click({ position: { x: 1, y: 1 } })
  await expect(detail.getByRole('button', { name: '実施日を決める' })).toBeVisible()
  await detail.getByRole('button', { name: '実施日を決める' }).click()
  await picker.getByRole('button', { name: '明日', exact: true }).click()
  await expect(picker).toHaveCount(0)
  await expect(detail).toBeVisible()
  await expect(detail.locator('.detail-meta button')).toHaveText([formatDate(offsetDate(localDate(), 1)), '今日', '将来'])
  await detail.getByRole('button', { name: 'シートを閉じる' }).click()
  await expect(nav.getByRole('button', { name: '将来' })).toHaveAttribute('aria-current', 'page')
  await expect(names).toHaveText(['新しい目標'])
  await nav.getByRole('button', { name: '明日以降' }).click()
  await expect(card(page, 'いつか学ぶ')).toBeVisible()
  await button(page, 'いつか学ぶ').click()
  await expect(detail.getByLabel('メモ')).toHaveValue('元のメモ')
  await expect(detail.locator('.done-items')).toContainText('本を読む')
  await detail.locator('.detail-meta button').first().click()
  await picker.getByRole('button', { name: '将来', exact: true }).click()
  await button(page, 'シートを閉じる').click()
  await nav.getByRole('button', { name: '将来' }).click()
  await button(page, 'いつか学ぶ').click()
  await detail.getByRole('button', { name: '実施日を決める' }).click()
  await picker.getByRole('button', { name: formatDate(localDate()), exact: true }).click()
  await expect(detail).toBeVisible()
  await expect(detail.locator('.detail-meta button')).toHaveText([formatDate(localDate()), '明日', '将来'])
  await detail.getByRole('button', { name: 'シートを閉じる' }).click()
  await expect(names).toHaveText(['新しい目標'])
  await page.reload()
  await expect(card(page, 'いつか学ぶ')).toHaveCount(1)
})

test('legacy IndexedDB preferences are ignored and tasks are retained', async ({ page }) => {
  await page.goto('/')
  await add(page, '保存済みのタスク')
  await page.evaluate(async () => {
    const database = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('mytodo', 1)
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const transaction = database.transaction('data', 'readwrite')
    const store = transaction.objectStore('data')
    const request = store.get('current')
    request.onsuccess = () => {
      const data = request.result
      data.settings.sort = { 今日: '予定日の昇順', 今後の予定: '重要なタスクを先頭に表示' }
      store.put(data, 'current')
    }
    await new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
    database.close()
  })
  await page.reload()
  await expect(card(page, '保存済みのタスク')).toBeVisible()
  await expect(page.getByLabel('並び替え')).toHaveCount(0)
  await swipeTo(page, '明日以降')
  await expect(page.getByLabel('並び替え')).toHaveCount(0)
})

test('add sheet keeps the date anchor on save and cancel', async ({ page }) => {
  await page.goto('/')
  await swipeTo(page, '明日以降')
  const heading = page.locator('.date-heading button').nth(10)
  const dialog = page.getByRole('dialog', { name: 'タスクを追加' })
  await heading.evaluate(element => element.closest('.page-scroll')!.scrollBy(0, element.getBoundingClientRect().top - 250))
  const top = () => heading.evaluate(element => element.getBoundingClientRect().top)
  const originalTop = await top()
  await heading.tap()
  await dialog.getByLabel('タスク名').fill('空の日から追加')
  await page.locator('.date-section').first().evaluate(element => { (element as HTMLElement).style.paddingTop = '45px' })
  await dialog.getByRole('button', { name: '追加', exact: true }).tap()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => Math.abs(await top() - originalTop)).toBeLessThan(2)
  await expect(heading).toBeInViewport()
  await expect(card(page, '空の日から追加')).toBeInViewport()

  await heading.tap()
  await dialog.getByLabel('タスク名').fill('追加済みの日から追加')
  await dialog.getByRole('button', { name: '追加', exact: true }).tap()
  await expect(dialog).toBeHidden()
  await expect.poll(async () => Math.abs(await top() - originalTop)).toBeLessThan(2)
  await expect(card(page, '追加済みの日から追加')).toBeInViewport()

  await heading.tap()
  await dialog.getByRole('button', { name: 'シートを閉じる' }).tap()
  await expect.poll(async () => Math.abs(await top() - originalTop)).toBeLessThan(2)
})

test('add details disclosure preserves focused form fields through a keyboard viewport change', async ({ page }) => {
  await page.goto('/')
  await button(page, 'タスクを追加').tap()
  const dialog = page.getByRole('dialog', { name: 'タスクを追加' })
  const title = dialog.getByLabel('タスク名')
  const details = dialog.locator('details')
  const disclosure = details.locator('summary')
  await title.fill('詳細を入力するタスク')
  await expect(title).toBeFocused()
  await page.evaluate(() => {
    const viewport = visualViewport!
    Object.defineProperty(viewport, 'height', { configurable: true, value: 340 })
    viewport.dispatchEvent(new Event('resize'))
  })
  await disclosure.tap()
  await expect(details).toHaveAttribute('open', '')
  await expect(dialog).toBeVisible()
  await expect(title).toHaveValue('詳細を入力するタスク')
  const date = futureDates(localDate())[0]
  await dialog.getByLabel('予定日').fill(date)
  await dialog.getByLabel('メモ').fill('詳細に書いたメモ')
  await disclosure.tap()
  await expect(details).not.toHaveAttribute('open', '')
  await expect(dialog).toBeVisible()
  await expect(card(page, '詳細を入力するタスク')).toHaveCount(0)
  await disclosure.tap()
  await expect(dialog.getByLabel('予定日')).toHaveValue(date)
  await expect(dialog.getByLabel('メモ')).toHaveValue('詳細に書いたメモ')
  await dialog.getByRole('button', { name: '追加', exact: true }).tap()
  await expect(dialog).toBeHidden()
  await page.evaluate(() => {
    const viewport = visualViewport!
    Reflect.deleteProperty(viewport, 'height')
    viewport.dispatchEvent(new Event('resize'))
  })
  await swipeTo(page, '明日以降')
  await expect(card(page, '詳細を入力するタスク').getByRole('button', { name: '重要' }))
    .toHaveAttribute('aria-pressed', 'false')
})

test('version 1 backup preserves undated tasks, sorting settings, and dates outside the range', async ({ page }) => {
  await page.goto('/')
  const today = localDate()
  const outside = offsetDate(futureDates(today).at(-1)!, 1)
  const time = iso()
  const legacy = fresh()
  Object.assign(legacy.settings, { sort: { 今後の予定: '重要なタスクを先頭に表示' } })
  legacy.groups.push({ id: 'work', name: '仕事', color: '#a18bfa', collapsed: true })
  const base = { completed: false, completedAt: null, deletedAt: null, createdAt: time, updatedAt: time,
    important: true, note: '元のメモ', checklist: [{ id: 'check', title: '元の項目', checked: true }], groupId: 'work', order: 0 }
  legacy.tasks.push({ ...base, id: 'old', title: '既存の未設定タスク', date: null },
    { ...base, id: 'later', title: '表示期間外', date: outside })
  await button(page, '設定').click()
  page.once('dialog', dialog => dialog.accept())
  await page.locator('input[type=file]').setInputFiles({
    name: 'legacy.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)),
  })
  await expect(page.locator('.toast')).toContainText('復元しました')
  await button(page, '閉じる').click()
  await page.getByText('日付未設定（1件）').click()
  await button(page, '既存の未設定タスク').click()
  const detail = page.getByRole('dialog', { name: 'タスクの詳細' })
  await expect(detail.getByRole('button', { name: '日付未設定' })).toBeVisible()
  await expect(detail.getByText('仕事', { exact: true })).toHaveCount(0)
  await expect(detail.locator('.done-items')).toContainText('元の項目')
  await expect(detail.getByRole('button', { name: /重要/ })).toHaveCount(0)
  await expect(detail.getByLabel('メモ')).toHaveValue('元のメモ')
  await detail.getByRole('button', { name: 'シートを閉じる' }).click()
  await button(page, 'シートを閉じる').click()
  await page.reload()
  await swipeTo(page, '明日以降')
  await expect(page.getByLabel('並び替え')).toHaveCount(0)
  await expect(button(page, '表示期間外')).toHaveCount(0)
  expect(await page.evaluate(async () => {
    return new Promise<string>((resolve, reject) => {
      const open = indexedDB.open('mytodo', 1)
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const request = db.transaction('data').objectStore('data').get('current')
        request.onerror = () => reject(request.error)
        request.onsuccess = () => {
          resolve(request.result.tasks.find((task: { id: string }) => task.id === 'later').date)
          db.close()
        }
      }
    })
  })).toBe(outside)
})

test('touch drag inserts at a line within a date and across dates including empty days', async ({ page, context }) => {
  await page.goto('/')
  await swipeTo(page, '明日以降')
  const [first, second, third] = futureDates(localDate()).map(date => page.locator(`[data-date="${date}"]`))
  const dialog = page.getByRole('dialog', { name: 'タスクを追加' })
  for (const [section, name] of [[first, 'ジム'], [first, '複合機'], [third, '買い物']] as const) {
    await section.locator('h2 button').click()
    await dialog.getByLabel('タスク名').fill(name)
    await dialog.getByRole('button', { name: '追加' }).click()
    await expect(dialog).toBeHidden()
  }
  const touch = await context.newCDPSession(page)
  async function drag(name: string, target: typeof first, yFraction: number) {
    const source = (await card(page, name).boundingBox())!
    const end = (await target.boundingBox())!
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchStart', touchPoints: [{ x: source.x + 10, y: source.y + 20 }],
    })
    await expect(page.locator('.floating-card')).toBeVisible()
    await touch.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: end.x + 14, y: end.y + end.height * yFraction }],
    })
    await expect(page.locator('.drop-line')).toBeVisible()
    expect((await page.locator('.drop-line').boundingBox())!.height).toBe(3)
    await expect(page.locator('.drop-space, .drop-hover')).toHaveCount(0)
    expect((await target.boundingBox())!.height).toBe(end.height)
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.locator('.floating-card')).toHaveCount(0)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  await button(page, 'ジム').click()
  const sheet = page.getByRole('dialog')
  await sheet.getByLabel('新しい項目').fill('運動靴')
  await sheet.getByRole('button', { name: 'チェック項目を追加' }).click()
  await button(page, 'シートを閉じる').click()
  await drag('複合機', card(page, 'ジム'), -1)
  await expect(first.locator('.task-name')).toHaveText(['複合機', 'ジム'])
  await drag('ジム', second.locator('h2 button'), .85)
  await expect(second.locator('.task-name')).toHaveText(['ジム'])
  await expect(second.getByRole('checkbox', { name: '運動靴' })).toBeVisible()
  await drag('ジム', card(page, '買い物'), .2)
  await expect(third.locator('.task-name')).toHaveText(['ジム', '買い物'])
  await page.reload()
  await swipeTo(page, '明日以降')
  await expect(third.locator('.task-name')).toHaveText(['ジム', '買い物'])
  await expect(page.locator('.task-name')).toHaveCount(3)
  const source = (await card(page, 'ジム').boundingBox())!
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart', touchPoints: [{ x: source.x + 10, y: source.y + 20 }],
  })
  await expect(page.locator('.floating-card')).toBeVisible()
  const scrollStart = await page.locator('.page-scroll').evaluate(el => el.scrollTop)
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove', touchPoints: [{ x: source.x + 10, y: (await page.evaluate(() => innerHeight)) - 14 }],
  })
  await expect.poll(() => page.locator('.page-scroll').evaluate(el => el.scrollTop)).toBeGreaterThan(scrollStart)
  await touch.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
  await expect(page.locator('.floating-card')).toHaveCount(0)
  await button(page, 'ジム').click()
  await expect(page.locator('.detail-meta').getByRole('button').first())
    .toHaveText(formatDate(futureDates(localDate())[2]))
})

test('midnight merges carried tasks with today tasks and preserves manual order across reload', async ({ page, context }) => {
  await page.clock.install({ time: new Date('2026-11-20T23:58:00+09:00') })
  await page.goto('/')
  await add(page, '洗濯')
  await swipeTo(page, '明日以降')
  const heading = page.locator('[data-date="2026-11-21"] h2 button')
  const dialog = page.getByRole('dialog', { name: 'タスクを追加' })
  for (const name of ['ジム', '買い物']) {
    await heading.click()
    await dialog.getByLabel('タスク名').fill(name)
    await dialog.getByRole('button', { name: '追加' }).click()
    await expect(dialog).toBeHidden()
  }
  await swipeTo(page, '今日')
  await expect(page.locator('.task-name')).toHaveText(['洗濯'])
  await page.clock.fastForward(121_000)
  await expect(page.locator('.task-name')).toHaveText(['洗濯', 'ジム', '買い物'])
  const source = (await card(page, '洗濯').boundingBox())!
  const target = (await card(page, 'ジム').boundingBox())!
  await page.mouse.move(source.x + 15, source.y + 15)
  await page.mouse.down()
  await expect(page.locator('.floating-card')).toBeVisible()
  await page.mouse.move(target.x + 15, target.y + target.height * .8)
  await expect(page.locator('.drag-slot').filter({ has: button(page, 'ジム') })
    .locator('.target-after .drop-line')).toBeVisible()
  await page.mouse.up()
  await expect(page.locator('.floating-card')).toHaveCount(0)
  await expect(page.locator('main .drag-slot .task-name')).toHaveText(['ジム', '洗濯', '買い物'])
  await page.close()
  const reopened = await context.newPage()
  await reopened.clock.install({ time: new Date('2026-11-21T08:00:00+09:00') })
  await reopened.goto('/')
  await expect(reopened.locator('.task-name')).toHaveText(['ジム', '洗濯', '買い物'])
  await button(reopened, '洗濯').click()
  await expect(reopened.locator('.detail-meta').getByRole('button').first()).toHaveText(formatDate('2026-11-21'))
})

test('first launch after several days rolls tasks forward without changing importance', async ({ page, context }) => {
  await page.clock.install({ time: new Date('2026-11-20T20:00:00+09:00') })
  await page.goto('/')
  await swipeTo(page, '明日以降')
  await page.locator('[data-date="2026-11-21"] h2 button').click()
  const dialog = page.getByRole('dialog', { name: 'タスクを追加' })
  await dialog.getByLabel('タスク名').fill('翌日初回起動')
  await dialog.getByRole('button', { name: '追加' }).click()
  await expect(dialog).toBeHidden()
  await page.close()
  const next = await context.newPage()
  await next.clock.install({ time: new Date('2026-11-25T08:00:00+09:00') })
  await next.goto('/')
  await expect(next.locator('.task-name')).toHaveCount(1)
  await button(next, '翌日初回起動').click()
  await expect(next.locator('.detail-meta button').first()).toHaveText(formatDate('2026-11-25'))
  await button(next, 'シートを閉じる').click()
  await next.clock.setSystemTime(new Date('2026-11-28T08:00:00+09:00'))
  await next.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect(next.locator('.page-title span')).toHaveText(formatDate('2026-11-28'))
  await button(next, '翌日初回起動').click()
  await expect(next.locator('.detail-meta button').first()).toHaveText(formatDate('2026-11-28'))
})

test('legacy groups merge into one draggable list', async ({ page }) => {
  await page.goto('/')
  const legacy = fresh()
  legacy.settings.ungroupedCollapsed = true
  legacy.groups.push({ id: 'clean', name: '掃除', color: '#a18bfa', collapsed: false })
  const time = iso()
  const base = { date: localDate(), createdAt: time, updatedAt: time, completed: false, completedAt: null,
    deletedAt: null, note: '保存済みのメモ', important: true, checklist: [], order: 0 }
  legacy.tasks.push({ ...base, id: 'a', title: '買い物', groupId: null },
    { ...base, id: 'b', title: '勉強', groupId: null, order: 1 },
    { ...base, id: 'c', title: '風呂', groupId: 'clean', order: 2 })
  await button(page, '設定').click()
  page.once('dialog', dialog => dialog.accept())
  await page.locator('input[type=file]').setInputFiles({
    name: 'previous.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(legacy)),
  })
  await expect(page.locator('.toast')).toContainText('復元しました')
  await button(page, '閉じる').click()
  await expect(page.getByText('未分類')).toHaveCount(0)
  await button(page, 'シートを閉じる').click()
  const cards = page.locator('main .task-name')
  await expect(page.locator('main .task-name')).toHaveText(['買い物', '勉強', '風呂'])
  async function drag(name: string, destination: ReturnType<Page['locator']>, fraction: number) {
    const from = (await card(page, name).boundingBox())!
    await page.mouse.move(from.x + 15, from.y + 15)
    await page.mouse.down()
    await expect(page.locator('.floating-card')).toBeVisible()
    const to = (await destination.boundingBox())!
    await page.mouse.move(to.x + 15, to.y + to.height * fraction)
    const line = fraction < .5
      ? destination.locator('..').locator('..').locator('.target-before .drop-line')
      : destination.locator('.drop-line')
    await expect(line).toBeVisible()
    await page.mouse.up()
    await expect(page.locator('.floating-card')).toHaveCount(0)
  }
  await drag('勉強', card(page, '買い物'), .2)
  await expect(cards).toHaveText(['勉強', '買い物', '風呂'])
  await drag('風呂', card(page, '勉強'), .2)
  await page.reload()
  await expect(cards).toHaveText(['風呂', '勉強', '買い物'])
})

test('backup is downloadable and import replaces atomically after validation', async ({ page }) => {
  await page.goto('/')
  await add(page, 'バックアップ対象')
  await button(page, '設定').click()
  const download = page.waitForEvent('download')
  await button(page, 'エクスポート').click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^mytodo-.*\.json$/)
  const input = page.locator('input[type=file]')
  await input.setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"version":0}') })
  await expect(page.locator('.toast')).toContainText('読み込めません')
  await button(page, '閉じる').click()
  await expect(card(page, 'バックアップ対象')).toHaveCount(1)
  await button(page, 'シートを閉じる').click()
  await add(page, 'あとで追加')
  await button(page, '設定').click()
  page.once('dialog', dialog => dialog.accept())
  await input.setInputFiles((await file.path())!)
  await expect(page.locator('.toast')).toContainText('復元しました')
  await expect(card(page, 'あとで追加')).toHaveCount(0)
  await button(page, '閉じる').click()
  const recovery = page.waitForEvent('download')
  await button(page, 'JSON復元前のデータを保存').click()
  expect((await recovery).suggestedFilename()).toBe('mytodo-before-import.json')
  await expect(card(page, 'バックアップ対象')).toHaveCount(1)
})

test('completion history survives midnight, old backup restoration and restart', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-18T23:58:00+09:00') })
  await page.goto('/')
  const record = fresh()
  const old = '2026-09-01T00:00:00.000Z'
  record.tasks.push({ id: 'past-completed', title: '以前の完了履歴', date: '2026-09-01', groupId: null,
    important: true, note: '以前のメモ', checklist: [], completed: true, completedAt: old,
    createdAt: old, updatedAt: old, deletedAt: null, order: 0 })
  await button(page, '設定').click()
  const settings = page.getByRole('dialog', { name: '設定' })
  await expect(settings.locator('summary').filter({ hasText: '完了履歴' })).toHaveCount(0)
  page.once('dialog', dialog => dialog.accept())
  await page.locator('input[type=file]').setInputFiles({
    name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(record)),
  })
  await expect(page.locator('.toast')).toContainText('復元しました')
  await settings.getByRole('button', { name: 'シートを閉じる' }).click()
  await add(page, '今回の完了')
  await card(page, '今回の完了').getByRole('button', { name: '完了にする' }).click()
  await expect(page.getByText('完了済み（2件）')).toBeVisible()
  await page.clock.fastForward(180_000)
  await expect(page.getByText('完了済み（2件）')).toBeVisible()
  await page.reload()
  await page.getByText('完了済み（2件）').click()
  const completed = page.locator('.today-completed')
  await expect(completed.getByRole('button', { name: '以前の完了履歴' })).toBeVisible()
  await expect(completed.getByRole('button', { name: '今回の完了' })).toBeVisible()
  await expect(completed.getByRole('button', { name: '重要' })).toHaveCount(0)
  await completed.getByRole('button', { name: '以前の完了履歴' }).click()
  await expect(page.getByLabel('メモ')).toHaveValue('以前のメモ')
  await button(page, 'シートを閉じる').click()
  await completed.locator('.history-row').filter({ hasText: '以前の完了履歴' }).getByRole('button', { name: '戻す' }).click()
  await expect(card(page, '以前の完了履歴').getByRole('button', { name: '重要' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('navigation').getByRole('button', { name: '明日以降' }).click()
  await expect(page.getByRole('button', { name: '重要' })).toHaveCount(0)
})

test('future stars preserve scroll and the order within a date', async ({ page }) => {
  await page.goto('/')
  await swipeTo(page, '明日以降')
  const section = page.locator('.date-section').nth(15)
  for (const title of ['先の予定', '次の予定']) {
    await section.locator('h2 button').click()
    await page.getByLabel('タスク名').fill(title)
    await button(page, '追加').click()
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
  // Allow the add sheet to restore its anchor before positioning the list.
  await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  await page.evaluate(() => Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {}))))
  await section.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const y = await page.locator('.page-scroll').evaluate(el => el.scrollTop)
  expect(y).toBeGreaterThan(0)
  const star = card(page, '次の予定').getByRole('button', { name: '重要' })
  for (const pressed of [true, false, true]) {
    const box = (await star.boundingBox())!
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
    await expect(star).toHaveAttribute('aria-pressed', String(pressed))
    await expect(section.locator('.task-name')).toHaveText(['先の予定', '次の予定'])
    expect(await page.locator('.page-scroll').evaluate(el => el.scrollTop)).toBe(y)
  }
  await page.reload()
  await swipeTo(page, '明日以降')
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(section.locator('.task-name')).toHaveText(['先の予定', '次の予定'])
})

test('mobile footer and inline subtasks survive reload, undo and parent moves', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await page.goto('/')
  const nav = page.locator('nav')
  async function footer() {
    await expect.poll(() => nav.evaluate(el => Math.round(el.getBoundingClientRect().bottom - innerHeight))).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
  }
  await footer()
  const data = fresh()
  const now = iso()
  for (let i = 0; i < 22; i++) data.tasks.push({
    id: String(i), title: '親' + i, date: localDate(), createdAt: now, updatedAt: now,
    completed: false, completedAt: null, deletedAt: null, note: '', important: false,
    groupId: null, order: i, checklist: i ? [] : Array.from({ length: 11 }, (_, j) => ({
      id: String(j), title: j === 10 ? '長い名前'.repeat(20) : '子' + j, checked: false,
    })),
  })
  await button(page, '設定').click()
  await expect(page.getByText('グループ')).toHaveCount(0)
  page.once('dialog', dialog => dialog.accept())
  await page.locator('input[type=file]').setInputFiles({
    name: 'tasks.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  await button(page, '閉じる').click()
  await button(page, 'シートを閉じる').click()
  const parent = card(page, '親0')
  await expect(parent.getByRole('checkbox')).toHaveCount(11)
  await parent.getByRole('checkbox', { name: '子0' }).tap()
  await expect(parent.getByRole('checkbox')).toHaveCount(10)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.reload()
  await expect(parent.getByRole('checkbox')).toHaveCount(10)
  await page.locator('.today-completed summary').click()
  const row = page.locator('.today-completed .history-row')
  await expect(row).toContainText('親0子0')
  await row.getByText('戻す').click()
  await expect(parent.getByRole('checkbox')).toHaveCount(11)
  await page.locator('.page-scroll').evaluate(el => el.scrollTo(0, el.scrollHeight))
  await footer()
  const last = card(page, '親21').locator('.delete')
  const box = (await last.boundingBox())!
  expect(box.y + box.height).toBeLessThanOrEqual((await nav.boundingBox())!.y)
  await last.tap()
  await button(page, '元に戻す').tap()
  await button(page, '親0').click()
  const sheet = page.getByRole('dialog')
  await sheet.getByRole('checkbox', { name: '子1' }).tap()
  await sheet.locator('summary').click()
  await sheet.getByText('戻す').tap()
  await sheet.getByText('明日', { exact: true }).click()
  await button(page, 'シートを閉じる').click()
  await nav.getByText('明日以降').click()
  await expect(parent.getByRole('checkbox')).toHaveCount(11)
  await nav.getByText('今日').click()
  await button(page, 'タスクを追加').tap()
  await page.setViewportSize({ width: 320, height: 390 })
  await button(page, 'シートを閉じる').click()
  await page.setViewportSize({ width: 320, height: 680 })
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await footer()
})

test('subtask stars, undo, completed trash and detail counts stay independent', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 })
  await page.goto('/')
  await add(page, '買い物')
  await button(page, '買い物').tap()
  const detail = page.getByRole('dialog', { name: 'タスクの詳細' })
  for (const title of ['米', '卵']) {
    await detail.getByLabel('新しい項目').fill(title)
    await detail.getByLabel('チェック項目を追加').click()
  }
  await button(page, 'シートを閉じる').tap()
  const parent = card(page, '買い物')
  const rows = parent.locator('.subtask-row')
  const star = button(page, '卵の重要')
  await star.tap()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(parent.locator(':scope > .star')).toHaveAttribute('aria-pressed', 'false')
  await expect(rows.last()).toHaveClass(/important/)
  await expect(rows.first()).not.toHaveClass(/important/)
  await expect(detail).toHaveCount(0)
  await expect(parent).not.toContainText('0/2')
  for (const selector of ['.star', '.delete']) {
    const boxes = await parent.locator(selector).evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().x))
    expect(boxes).toHaveLength(3)
    expect(new Set(boxes).size).toBe(1)
  }
  await page.reload()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await expect(rows.locator('label')).toHaveText(['米', '卵'])
  await button(page, '卵を削除').tap()
  await expect(rows).toHaveCount(1)
  await button(page, '元に戻す').tap()
  await expect(star).toHaveAttribute('aria-pressed', 'true')
  await rows.last().getByRole('checkbox').tap()
  await expect(rows).toHaveCount(1)
  const completed = page.locator('.today-completed')
  await completed.locator('summary').tap()
  await completed.getByLabel('卵を削除').tap()
  await expect(completed).toHaveCount(0)
  await expect(page.locator('.toast')).toHaveCount(0)
  await button(page, '設定').tap()
  await page.getByText('ゴミ箱（1件）').tap()
  await page.locator('.history-row').filter({ hasText: '卵' }).getByText('戻す').tap()
  await button(page, 'シートを閉じる').tap()
  await expect(completed.locator('summary')).toContainText('1件')
  await button(page, '買い物').tap()
  await expect(detail.locator('h3 .muted')).toHaveText('1/2')
  await detail.locator('.done-items summary').tap()
  await detail.getByLabel('卵を削除').tap()
  await expect(detail.locator('h3 .muted')).toHaveText('0/1')
  await expect(page.locator('.toast')).toHaveCount(0)
  await detail.getByLabel('項目を削除').tap()
  await button(page, '元に戻す').tap()
  await expect(detail.getByLabel('チェック項目名')).toHaveValue('米')
  await button(page, 'シートを閉じる').tap()
  await page.reload()
  await expect(rows.locator('label')).toHaveText(['米'])
  await expect(completed).toHaveCount(0)
})

test('keyboard dismissal: repeated add, cancel, blurred panel and delayed viewport changes', async ({ page }) => {
  test.setTimeout(60_000)
  await page.goto('/')
  const pane = page.locator('.page-scroll')
  const sheet = page.locator('.sheet')
  const nav = page.locator('.page-tabs')
  const title = sheet.getByLabel('タスク名')
  async function viewport(reduced: boolean) {
    await page.evaluate(small => {
      const v = window.visualViewport!
      if (small) {
        Object.defineProperty(v, 'height', { configurable: true, value: 310 })
        Object.defineProperty(v, 'offsetTop', { configurable: true, value: 42 })
      } else {
        Reflect.deleteProperty(v, 'height')
        Reflect.deleteProperty(v, 'offsetTop')
      }
      v.dispatchEvent(new Event('resize'))
      v.dispatchEvent(new Event('scroll'))
    }, reduced)
  }
  async function bottom(target: typeof nav, y?: number) {
    await expect.poll(() => target.evaluate((node, expected) =>
      Math.abs(node.getBoundingClientRect().bottom - (expected ?? innerHeight)), y)).toBeLessThan(1)
  }
  await bottom(nav)
  await page.addStyleTag({ content: ':root { --safe-bottom: 34px }' })
  for (let i = 0; i < 10; i++) {
    await button(page, 'タスクを追加').tap()
    await expect(title).toBeFocused()
    await viewport(true)
    await bottom(sheet, 352)
    if (i % 2 === 0) {
      await title.blur()
      // Even a delayed or missing final resize must not leave the panel lifted.
      await bottom(sheet)
      await button(page, 'シートを閉じる').tap()
    } else {
      await title.fill('日本語の入力' + i)
      if (i % 4 === 1) await title.press('Enter')
      else await button(page, '追加').tap()
    }
    await bottom(nav)
    await viewport(false)
    await bottom(nav)
    expect(await page.evaluate(() => scrollY)).toBe(0)
  }
  await expect(page.locator('.task-name')).toHaveCount(5)
  await button(page, '日本語の入力9').tap()
  await title.fill('変更後')
  await viewport(true)
  await sheet.getByLabel('メモ').fill('メモ入力')
  await sheet.getByLabel('新しい項目').fill('テスト項目')
  await sheet.getByLabel('チェック項目を追加').click()
  await viewport(false)
  await button(page, 'シートを閉じる').tap()
  await expect(card(page, '変更後')).toContainText('テスト項目')
  await bottom(nav)

  await nav.getByText('将来').tap()
  await add(page, '将来の目標')
  await bottom(nav)
  await nav.getByText('明日以降').tap()
  const heading = page.locator('.date-heading button').nth(15)
  await heading.evaluate(el => Promise.all(el.closest('.today-content, .future-content')!.getAnimations().map(a => a.finished)))
  await heading.evaluate(el => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
  const before = await pane.evaluate(el => el.scrollTop)
  expect(before).toBeGreaterThan(0)
  const box = (await heading.boundingBox())!
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2)
  await expect(title).toBeFocused()
  expect(await pane.evaluate(el => el.scrollTop)).toBe(before)
  await title.fill('予定')
  await viewport(true)
  await title.press('Enter')
  await bottom(nav)
  await viewport(false)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('pageshow'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await bottom(nav)
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(before)
})

test('keyboard dismissal: long list survives residual document pan after the sheet closes', async ({ page }) => {
  await page.goto('/')
  await page.setViewportSize({ width: 375, height: 540 })
  const pane = page.locator('.page-scroll')
  for (let i = 0; i < 12; i++) await add(page, '用事' + i)
  await pane.evaluate(el => el.scrollTop = 180)
  const y = await pane.evaluate(el => el.scrollTop)
  expect(y).toBeGreaterThan(0)
  await button(page, 'タスクを追加').tap()
  await page.getByLabel('タスク名').fill('追加分')
  await button(page, '追加').tap()
  await expect(page.locator('.sheet')).toHaveCount(0)
  // Simulate WebKit panning the document independently of the task list.
  await page.addStyleTag({ content: 'body { height: calc(100% + 90px) }' })
  const pan = await page.evaluate(() => { window.scrollTo(0, 53); return scrollY })
  expect(pan).toBeGreaterThan(0)
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0)
  await expect.poll(() => pane.evaluate(el => el.scrollTop)).toBe(y)
  await expect.poll(() => page.locator('nav').evaluate(el => el.getBoundingClientRect().bottom)).toBe(540)
})

test('standalone viewport diagnostics distinguish screen height from the web window', async ({ page }) => {
  await page.setViewportSize({ width: 402, height: 812 })
  await page.addInitScript(() => {
    Object.defineProperty(screen, 'height', { value: 874 })
    Object.defineProperty(screen, 'width', { value: 402 })
  })
  await page.goto('/')
  await expect(page.locator('meta[name="apple-mobile-web-app-status-bar-style"]')).toHaveCount(0)
  await expect(page.locator('meta[name="apple-mobile-web-app-capable"]')).toHaveAttribute('content', 'yes')
  await page.addStyleTag({ content: ':root { --safe-top: 62px; --safe-bottom: 34px }' })
  let snapshot = ''
  page.once('dialog', async dialog => { snapshot = dialog.message(); await dialog.dismiss() })
  for (let n = 0; n < 5; n++) await page.locator('nav [aria-current]').tap()
  expect(snapshot).toContain('screen − inner: 62')
  expect(snapshot).toContain('viewport gap: 0')
  expect(snapshot).toContain('safe top/bottom: 62px / 34px')
  expect(await page.locator('nav').evaluate(el => el.getBoundingClientRect().bottom)).toBe(812)
})

test('completed parent and child actions align and subtask swipes leave controls untouched', async ({ page, context, browserName }) => {
  await page.setViewportSize({ width: 320, height: 680 })
  await page.goto('/')
  const data = fresh()
  const now = iso()
  const base = { createdAt: now, updatedAt: now, deletedAt: null, note: '', important: false,
    groupId: null, order: 0, completed: false, completedAt: null, date: localDate() }
  const long = '長い名前'.repeat(12)
  const checklist = Array.from({ length: 12 }, (_, i) => ({ id: String(i), title: '子' + i, checked: false }))
  data.tasks.push({ ...base, id: 'a', title: '親', checklist: [...checklist,
    { id: 'done', title: long, checked: true, completedAt: now }] },
    { ...base, id: 'b', title: '翌日の親', date: offsetDate(localDate(), 1), checklist },
    { ...base, id: 'c', title: long, completed: true, completedAt: now, checklist: [] })
  await button(page, '設定').click()
  page.once('dialog', dialog => dialog.accept())
  await page.locator('input[type=file]').setInputFiles({
    name: 'tasks.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)),
  })
  await button(page, '閉じる').click()
  await button(page, 'シートを閉じる').click()
  const row = page.locator('.subtask-row').first()
  const touch = browserName === 'chromium' ? await context.newCDPSession(page) : null
  async function gesture(selector: string, right = false) {
    const source = row.locator(selector)
    const tab = right ? '今日' : '明日以降'
    if (!touch) return swipeTo(page, tab, source)
    const rect = (await source.boundingBox())!
    const x = rect.x + rect.width / 2
    const y = rect.y + rect.height / 2
    await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
    for (const delta of [20, 50, 75]) {
      await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + (right ? delta : -delta), y }] })
    }
    await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    await expect(page.locator('h1')).toHaveText(tab)
    await page.locator('.today-content, .future-content').evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
  }
  for (const selector of ['label', '.star', '.delete']) {
    await gesture(selector)
    await gesture('input', true)
    await expect(page.locator('.subtask-row')).toHaveCount(12)
    await expect(row.locator('.star')).toHaveAttribute('aria-pressed', 'false')
    await expect(page.locator('.toast, .floating-card, .sheet')).toHaveCount(0)
  }
  await row.locator('.star').tap()
  await expect(row.locator('.star')).toHaveAttribute('aria-pressed', 'true')
  await page.locator('.today-completed summary').tap()
  const rows = page.locator('.today-completed .history-row')
  await expect(rows).toHaveCount(2)
  for (const selector of ['.soft', '.danger']) {
    const buttons = rows.locator(selector)
    const [a, b] = await buttons.evaluateAll(nodes => nodes.map(node => {
      const { x, width, height } = node.getBoundingClientRect()
      return { x, width, height, text: node.textContent, color: getComputedStyle(node).backgroundColor }
    }))
    expect(a).toEqual(b)
    expect(a.text).toBe(selector === '.soft' ? '戻す' : '削除')
  }
  await expect(rows.last().locator('.parent-name')).toHaveText('親')
  await swipeTo(page, '明日以降', rows.last().locator('.danger'))
  await expect(page.locator('.subtask-row')).toHaveCount(12)
  await swipeTo(page, '今日', row.locator('span'))
  await expect(rows).toHaveCount(2)
  await rows.last().locator('.danger').tap()
  await expect(rows).toHaveCount(1)
  await expect(page.locator('.toast')).toHaveCount(0)
  await expect(page.locator('.subtask-row')).toHaveCount(12)
})
