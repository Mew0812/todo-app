import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addTask, backup, belongs, changeDate, fresh, futureDates, localDate, maintain, moveSomeday, flattenGroups, setSubtask, moveWithinDate, moveTomorrowToToday, offsetDate, preserveTomorrowMoves, restore, retention, toggleImportance, updateTask, type Task } from '../src/data/model.ts'

const now = new Date('2026-11-19T11:00:00+09:00')
const timestamp = now.toISOString()

test('someday is explicit, survives backups and rollover, and keeps its own manual order', () => {
  const current = localDate(now)
  const tomorrow = offsetDate(current, 1)
  const data = { ...fresh(), tasks: [task('legacy', { date: null }), task('scheduled', { date: tomorrow, important: true, note: '保つ' })] }
  const first = updateTask(data, 'scheduled', row => ({ ...row, someday: true }))
  const added = addTask(first, task('new', { someday: true, date: null }), false)
  const moved = moveSomeday(added, 'scheduled', 'new')
  const restored = backup.parse(JSON.parse(JSON.stringify(moved)))
  const after = maintain(restored, new Date('2026-11-22T00:00:00+09:00'))
  assert.deepEqual(moveTomorrowToToday(after, now), after)
  assert.deepEqual(after.tasks.filter(row => belongs(row, '将来', current)).sort((a, b) => a.order - b.order)
    .map(row => [row.id, row.date, row.important]), [['scheduled', null, true], ['new', null, false]])
  const back = updateTask(after, 'scheduled', row => changeDate(row, tomorrow)).tasks.find(row => row.id === 'scheduled')!
  assert.equal(back.note, '保つ')
  assert.equal(belongs(back, '明日以降', current), true)
  assert.equal(belongs(back, '将来', current), false)
})

test('manual tomorrow move preserves fields, excludes completed and trashed tasks, and keeps history after restore', () => {
  const current = localDate(now)
  const tomorrow = offsetDate(current, 1)
  const later = offsetDate(current, 2)
  const data = fresh()
  data.groups.push({ id: 'g', name: '仕事', color: '#a18bfa', collapsed: false })
  data.tasks = [
    task('target', { date: tomorrow, groupId: 'g', important: true, order: 6, note: 'メモ',
      checklist: [{ id: 'check', title: '確認', checked: true }] }),
    task('today', { date: current }), task('later', { date: later }),
    task('done', { date: tomorrow, completed: true, completedAt: timestamp }),
    task('trash', { date: tomorrow, deletedAt: timestamp }),
  ]
  const moved = moveTomorrowToToday(data, now)
  assert.deepEqual(moved.tasks[0], { ...data.tasks[0], date: current, updatedAt: timestamp })
  assert.deepEqual(moved.tasks.slice(1), data.tasks.slice(1))
  assert.deepEqual(backup.parse(JSON.parse(JSON.stringify(moved))).settings.tomorrowMoves, [current])
  const restored = preserveTomorrowMoves(moved, data)
  assert.equal(moveTomorrowToToday(restored, now), restored)
  const next = maintain(moved, new Date('2026-11-20T00:00:00+09:00'))
  assert.equal(next.tasks[0].date, tomorrow)
  assert.equal(next.tasks[2].date, later)
})
const today = localDate(now)
const yesterday = offsetDate(today, -1)
const tomorrow = offsetDate(today, 1)
test('future date range is consecutive across month ends, years and leap days', () => {
  for (const [today, first, last, count] of [
    ['2026-11-19', '2026-11-20', '2026-12-31', 42],
    ['2026-11-30', '2026-12-01', '2026-12-31', 31],
    ['2026-12-15', '2026-12-16', '2027-01-31', 47],
    ['2028-01-10', '2028-01-11', '2028-02-29', 50],
    ['2027-01-10', '2027-01-11', '2027-02-28', 49],
  ] as const) {
    const dates = futureDates(today)
    assert.equal(dates[0], first)
    assert.equal(dates.at(-1), last)
    assert.equal(dates.length, count)
    dates.forEach((date, index) => assert.equal(date, offsetDate(first, index)))
  }
})
const task = (id: string, options: Partial<Task> = {}): Task => ({
  id, title: id, date: yesterday, groupId: null, important: false, note: '', checklist: [],
  completed: false, completedAt: null, deletedAt: null, order: 0, createdAt: timestamp, updatedAt: timestamp, ...options,
})

test('overdue tasks roll forward, unscheduled and future tasks keep their dates', () => {
  const result = maintain({ ...fresh(), tasks: [task('a'), task('b', { date: null }), task('c', { date: tomorrow })] }, now)
  assert.deepEqual(result.tasks.map(row => row.date), [today, null, tomorrow])
  assert.deepEqual(result.tasks.filter(row => belongs(row, '今日', today)).map(row => row.id), ['a'])
  assert.deepEqual(result.tasks.filter(row => belongs(row, '明日以降', today)).map(row => row.id), ['c'])
  assert.equal(maintain(result, now), result)
})

test('completed tasks stay indefinitely while trash expires at 30 days', () => {
  const end = new Date(now.getTime() - retention).toISOString()
  const before = new Date(now.getTime() - retention + 1).toISOString()
  const result = maintain({ ...fresh(), tasks: [
    task('completed', { completed: true, completedAt: end }), task('deleted', { deletedAt: end }),
    task('recent-completed', { completed: true, completedAt: before }), task('recent-trash', { deletedAt: before }),
  ] }, now)
  assert.deepEqual(result.tasks.map(row => row.id), ['completed', 'recent-completed', 'recent-trash'])
})

test('restore retains original dates until active rollover', () => {
  for (const date of [null, tomorrow, yesterday]) {
    const row = restore(task('x', { date, completed: true, completedAt: timestamp }))
    assert.equal(row.date, date)
    assert.equal(row.completedAt, null)
    assert.equal(belongs(maintain({ ...fresh(), tasks: [row] }, now).tasks[0], '今日', today), date === yesterday)
  }
  assert.equal(restore(task('x', { deletedAt: timestamp }), true).deletedAt, null)
})

test('rollover preserves stars, order, and the dates of completed and deleted tasks', () => {
  const before = { ...fresh(), tasks: [
    task('overdue', { important: true, order: 4, note: 'keep' }),
    task('due', { date: tomorrow, order: 2 }),
    task('closed', { completed: true, completedAt: timestamp }),
    task('trashed', { deletedAt: timestamp }),
  ] }
  const next = new Date('2026-11-20T00:00:00+09:00')
  const rolled = maintain(before, next)
  assert.deepEqual(rolled.tasks.map(row => row.date), [tomorrow, tomorrow, yesterday, yesterday])
  assert.deepEqual(rolled.tasks.map(row => row.important), [true, false, false, false])
  assert.deepEqual(rolled.tasks.map(row => row.order), [4, 2, 0, 0])
  assert.equal(rolled.tasks[0].note, 'keep')
  assert.equal(rolled.tasks[2], before.tasks[2])
  assert.equal(rolled.tasks[3], before.tasks[3])
  const imported = backup.parse(JSON.parse(JSON.stringify(rolled)))
  assert.equal(maintain(imported, next), imported)
})
test('moving to an empty or populated date preserves task details and order on other dates', () => {
  const source = task('a', { date: today, groupId: 'g', note: 'memo', order: 3,
    checklist: [{ id: 'i', title: 'item', checked: true }] })
  const data = { ...fresh(), tasks: [task('b', { date: tomorrow }), task('c', { date: tomorrow, order: 1 }), source] }
  const moved = moveWithinDate(data, 'a', tomorrow, 'c')
  const ordered = [...moved.tasks].sort((a, b) => a.order - b.order)
  assert.deepEqual(ordered.map(row => row.id), ['b', 'a', 'c'])
  assert.deepEqual([ordered[1].date, ordered[1].groupId, ordered[1].note, ordered[1].checklist],
    [tomorrow, source.groupId, source.note, source.checklist])
  const emptyDate = offsetDate(tomorrow, 1)
  const empty = moveWithinDate(moved, 'a', emptyDate)
  assert.equal(empty.tasks.filter(row => row.date === emptyDate)[0].id, 'a')
  assert.equal(new Set(empty.tasks.map(row => row.id)).size, data.tasks.length)
})

test('flattening preserves section order and archived tasks; subtask times round trip', () => {
  const data = fresh()
  data.groups.push({ id: 'g', name: '仕事', color: '#a18bfa', collapsed: true })
  const grouped = task('a', { date: today, groupId: 'g', important: true, note: 'memo',
    checklist: [{ id: 'rice', title: '米', checked: true }, { id: 'tea', title: '茶', checked: false }] })
  data.tasks.push(grouped, task('b', { date: today, order: 9 }),
    { ...grouped, id: 'c', completed: true, completedAt: timestamp },
    { ...grouped, id: 'd', deletedAt: timestamp })
  const result = flattenGroups(data, today)
  assert.equal(flattenGroups(result, today), result)
  assert.deepEqual(result.tasks.map(t => t.groupId), [null, null, null, null])
  assert.deepEqual(result.tasks[0], { ...grouped, groupId: null, order: 1 })
  assert.equal(result.tasks[2].completedAt, timestamp)
  assert.equal(result.tasks[3].deletedAt, timestamp)
  const saved = updateTask(result, 'a', t => ({ ...t, checklist: setSubtask(t.checklist, 'tea', true) }))
  const items = backup.parse(JSON.parse(JSON.stringify(saved))).tasks[0].checklist
  assert.equal(items[0].completedAt, undefined)
  assert.ok(items[1].completedAt)
  assert.equal(setSubtask(items, 'tea', false)[1].checked, false)
})

test('backup rejects duplicate IDs, invalid dates, invalid version and orphaned groups', () => {
  const data = { ...fresh(), tasks: [task('a')] }
  assert.deepEqual(backup.parse(JSON.parse(JSON.stringify(data))), data)
  for (const invalid of [{ ...data, version: 2 }, { ...data, tasks: [task('a'), task('a')] },
    { ...data, tasks: [task('a', { date: '2026-02-30' })] }, { ...data, tasks: [task('a', { groupId: 'missing' })] }]) {
    assert.equal(backup.safeParse(invalid).success, false)
  }
})

test('legacy backup drops the sort preference and keeps task positions', () => {
  const data = { ...fresh(), tasks: [task('a', { order: 7 }), task('b', { order: 2 })] }
  const legacy = { ...data, settings: { ...data.settings,
    sort: { 今日: '予定日の昇順', すべて: '予定日の昇順', 今後の予定: '重要なタスクを先頭に表示' } } }
  const migrated = backup.parse(legacy)
  assert.deepEqual(migrated.settings, data.settings)
  assert.deepEqual(migrated.tasks, data.tasks)
})

test('a legacy importance flag never changes manual order', () => {
  const data = { ...fresh(), tasks: [task('first', { order: 0 }), task('second', { order: 1 })] }
  const updated = updateTask(data, 'second', row => ({ ...row, important: true }))
  assert.deepEqual(updated.tasks.map(row => row.order), [0, 1])
  assert.equal(backup.parse(updated).tasks[1].important, true)
})

test('importance only changes the flag and timestamp for scheduled tasks', () => {
  const data = { ...fresh(), tasks: [
    task('a', { date: today, order: 0 }), task('b', { date: today, order: 1 }),
    task('grouped', { date: today, groupId: 'g', order: 2 }),
    task('future', { date: tomorrow, order: 3 }),
  ] }
  for (const id of ['b', 'grouped', 'future']) {
    const starred = toggleImportance(data, id)
    const cleared = toggleImportance(starred, id)
    for (const [index, row] of data.tasks.entries()) {
      for (const result of [starred, cleared]) {
        const actual = result.tasks[index]
        assert.deepEqual(actual, { ...row, important: row.id === id && result === starred, updatedAt: actual.updatedAt })
      }
    }
  }
})

test('trash retention removes only expired subtasks', () => {
  const parent = task('parent', { date: today, checklist: [
    { id: 'expired', title: 'old', checked: true, deletedAt: new Date(now.getTime() - retention).toISOString() },
    { id: 'new', title: 'new', checked: false, deletedAt: now.toISOString(), important: true },
    { id: 'live', title: 'live', checked: true },
  ] })
  const result = maintain({ ...fresh(), tasks: [parent] }, now)
  assert.deepEqual(result.tasks, [{ ...parent, checklist: parent.checklist.slice(1) }])
})
