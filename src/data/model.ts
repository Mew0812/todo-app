import { z } from 'zod'

export const colors = ['#a18bfa', '#739cff', '#52bdee', '#51c7bd', '#62cb8b', '#a5c962',
  '#e6c45c', '#f5a367', '#f18285', '#f08eb7', '#cf8beb', '#c3a58b'] as const
export const tabs = ['今日', '明日以降', '将来'] as const
export type Tab = typeof tabs[number]
const id = z.string().min(1)
const timestamp = z.iso.datetime()
const date = z.iso.date()
const item = z.object({ id, title: z.string(), checked: z.boolean(), completedAt: timestamp.optional(),
  important: z.boolean().optional(), deletedAt: timestamp.optional() })
const task = z.object({
  id, title: z.string().trim().min(1), groupId: id.nullable(), date: date.nullable(),
  important: z.boolean(), note: z.string(), checklist: z.array(item),
  completed: z.boolean(), createdAt: timestamp, updatedAt: timestamp,
  completedAt: timestamp.nullable(), order: z.number().int().nonnegative(), deletedAt: timestamp.nullable(),
  scheduledOn: date.optional(), promotedOn: date.optional(),
  todayTop: z.number().int().nonnegative().optional(),
  someday: z.literal(true).optional(),
}).refine(t => t.completed === Boolean(t.completedAt) && unique(t.checklist.map(i => i.id)))
export const backup = z.object({
  version: z.literal(1),
  tasks: z.array(task),
  groups: z.array(z.object({
    id, name: z.string().trim().min(1).refine(name => [...name].length <= 10 && name !== '未分類'),
    color: z.enum(colors), collapsed: z.boolean(),
  })).max(12),
  settings: z.object({
    ungroupedCollapsed: z.boolean(),
    createdAt: timestamp, lastBackup: timestamp.nullable(),
    tomorrowMoves: z.array(date).optional(),
  }),
}).refine(data => unique(data.tasks.map(t => t.id))
  && unique(data.groups.map(g => g.id)) && unique(data.groups.map(g => g.name))
  && unique(data.groups.map(g => g.color))
  && data.tasks.every(t => t.groupId === null || data.groups.some(g => g.id === t.groupId)))

function unique(values: string[]) { return new Set(values).size === values.length }
export type Data = z.infer<typeof backup>
export type Task = z.infer<typeof task>
export type Item = z.infer<typeof item>
export const dayMs = 86_400_000
export const retention = 30 * dayMs
export const iso = () => new Date().toISOString()
export const fresh = (): Data => ({
  version: 1, tasks: [], groups: [],
  settings: { ungroupedCollapsed: false, createdAt: iso(), lastBackup: null },
})
export function calendarDate(date: Date) {
  const part = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${part(date.getMonth() + 1)}-${part(date.getDate())}`
}
export function localDate(date = new Date()) {
  // Japan Standard Time is UTC+09:00 year-round.
  return new Date(date.getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10)
}
export function nextMidnight(now = new Date()) {
  return Date.parse(offsetDate(localDate(now), 1) + 'T00:00:00+09:00')
}
export const parseDate = (value: string) => new Date(value + 'T00:00:00')
export function offsetDate(value: string, days: number) {
  const date = parseDate(value)
  date.setDate(date.getDate() + days)
  return calendarDate(date)
}
export function futureRange(today: string) {
  const end = parseDate(today)
  end.setDate(1)
  end.setMonth(end.getMonth() + 2)
  end.setDate(0)
  return { start: offsetDate(today, 1), end: calendarDate(end) }
}
export function futureDates(today: string) {
  const { start, end } = futureRange(today)
  const dates: string[] = []
  for (let date = start; date <= end; date = offsetDate(date, 1)) dates.push(date)
  return dates
}
const dateFormatter = new Intl.DateTimeFormat('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short' })
export const formatDate = (value: string | null) => value
  ? dateFormatter.format(parseDate(value))
  : '日付未設定'
export function trashItem(items: Item[], id: string, deletedAt?: string): Item[] {
  return items.map(item => item.id === id ? { ...item, deletedAt } : item)
}

export function setSubtask(items: Item[], id: string, checked: boolean): Item[] {
  return items.map(item => item.id !== id || item.checked === checked ? item
    : { ...item, checked, completedAt: checked ? iso() : undefined })
}

// Preserve the old Today section order, including collapsed rows.
export function flattenGroups(data: Data, today = localDate()): Data {
  if (!data.groups.length && !data.tasks.some(row => row.groupId !== null)) return data
  const rows = data.tasks.filter(row => belongs(row, '今日', today)).sort((a, b) => a.order - b.order)
  const sections = [null, ...data.groups.map(group => group.id)].map(id => {
    const tasks = rows.filter(row => row.groupId === id)
    return { tasks, priority: tasks.reduce((n, row) => Math.max(n, todayPriority(row, today)), 0) }
  })
  const ordered = sections.sort((a, b) => b.priority - a.priority).flatMap(section => section.tasks)
  if (ordered.length !== rows.length) throw new Error('旧グループの所属を確認できません。')
  const positions = new Map(ordered.map((row, index) => [row.id, index]))
  return { ...data, groups: [], tasks: data.tasks.map(row => ({
    ...row, groupId: null, order: positions.get(row.id) ?? row.order,
  })) }
}

export function maintain(data: Data, now = new Date()): Data {
  if ('sort' in data.settings) {
    const { sort: _obsolete, ...settings } = data.settings
    data = { ...data, settings }
  }
  const today = localDate(now)
  const cutoff = now.getTime() - retention
  let changed = false
  const tasks = data.tasks.flatMap(task => {
    const expiry = task.deletedAt
    if (expiry && Date.parse(expiry) <= cutoff) {
      changed = true
      return []
    }
    const checklist = task.checklist.filter(item => !item.deletedAt || Date.parse(item.deletedAt) > cutoff)
    if (checklist.length !== task.checklist.length) {
      task = { ...task, checklist }
      changed = true
    }
    if (!task.someday && !task.completed && !task.deletedAt && task.date && task.date < today) {
      changed = true
      return [{ ...task, date: today, updatedAt: now.toISOString() }]
    }
    return [task]
  })
  return changed ? { ...data, tasks } : data
}
export function belongs(task: Task, tab: Tab, today: string, rangeEnd?: string) {
  if (task.completed || task.deletedAt) return false
  if (tab === '将来') return task.someday === true
  if (task.someday || !task.date) return false
  return tab === '今日' ? task.date === today : task.date > today && task.date <= (rangeEnd ?? futureRange(today).end)
}

export function moveTomorrowToToday(data: Data, now = new Date()): Data {
  const today = localDate(now)
  const history = data.settings.tomorrowMoves ?? []
  if (history.includes(today)) return data
  const tomorrow = offsetDate(today, 1)
  let moved = false
  const tasks = data.tasks.map(task => {
    if (task.someday || task.date !== tomorrow || task.completed || task.deletedAt) return task
    moved = true
    return { ...task, date: today, updatedAt: now.toISOString() }
  })
  return moved ? { ...data, tasks, settings: { ...data.settings, tomorrowMoves: [...history, today] } } : data
}

export function preserveTomorrowMoves(current: Data, restored: Data): Data {
  const tomorrowMoves = [...new Set([
    ...(restored.settings.tomorrowMoves ?? []), ...(current.settings.tomorrowMoves ?? []),
  ])]
  return tomorrowMoves.length ? { ...restored, settings: { ...restored.settings, tomorrowMoves } } : restored
}

export function todayPriority(task: Task, today: string) {
  return task.date === today && localDate(new Date(task.createdAt)) === today ? task.todayTop ?? 0 : 0
}

export function addTask(data: Data, task: Task, atTop: boolean): Data {
  if (task.someday) return prependSomeday(data, task)
  const order = data.tasks.reduce((next, row) => Math.max(next, row.order + 1), 0)
  if (!atTop) return { ...data, tasks: [...data.tasks, { ...task, order }] }

  const tasks = data.tasks.map(row => !row.someday && row.date === task.date
    ? { ...row, order: row.order + 1 } : row)
  return { ...data, tasks: [...tasks, { ...task, order: 0 }] }
}

function prependSomeday(data: Data, task: Task): Data {
  const first = { ...task, someday: true as const, date: null, todayTop: undefined, order: 0 }
  const tasks = data.tasks.map(row => row.id === task.id ? first : row.someday ? { ...row, order: row.order + 1 } : row)
  return { ...data, tasks: tasks.some(row => row.id === task.id) ? tasks : [...tasks, first] }
}

export function moveSomeday(data: Data, id: string, beforeId?: string): Data {
  const active = data.tasks.filter(row => row.someday && !row.completed && !row.deletedAt)
    .sort((a, b) => a.order - b.order)
  const task = active.find(row => row.id === id)
  if (!task || beforeId === id) return data
  const ordered = active.filter(row => row.id !== id)
  const index = ordered.findIndex(row => row.id === beforeId)
  ordered.splice(index < 0 ? ordered.length : index, 0, task)
  const positions = new Map(ordered.map((row, order) => [row.id, order]))
  return { ...data, tasks: data.tasks.map(row => {
    const order = positions.get(row.id)
    return order === undefined || order === row.order ? row : { ...row, order }
  }) }
}

export function changeDate(task: Task, date: string): Task {
  return !task.someday && task.date === date ? task : { ...task, date, someday: undefined, todayTop: undefined }
}

export function moveWithinDate(data: Data, id: string, date: string, beforeId?: string): Data {
  const ordered = [...data.tasks].sort((a, b) => a.order - b.order)
  const eligible = (task: Task) => !task.someday && task.date === date && !task.completed && !task.deletedAt
  const moved = ordered.find(task => task.id === id && !task.someday && task.date && !task.completed && !task.deletedAt)
  if (!moved) return data
  const sameDay = ordered.filter(task => eligible(task) && task.id !== id)
  const destination = sameDay.findIndex(task => task.id === beforeId)
  sameDay.splice(destination < 0 ? sameDay.length : destination, 0, { ...changeDate(moved, date), updatedAt: iso() })
  let next = 0
  const positions = new Map(ordered.map((task, order) => {
    const row = eligible(task) || task.id === id ? sameDay[next++] : task
    return [row.id, row.order === order ? row : { ...row, order }]
  }))
  return { ...data, tasks: data.tasks.map(task => positions.get(task.id)!) }
}

export function updateTask(data: Data, id: string, apply: (task: Task) => Task): Data {
  const previous = data.tasks.find(task => task.id === id)
  if (!previous) return data
  const task = { ...apply(previous), updatedAt: iso() }
  if (!previous.someday && task.someday) return prependSomeday(data, task)
  if (previous.someday && !task.someday) task.order = data.tasks.reduce((max, row) => Math.max(max, row.order + 1), 0)
  return { ...data, tasks: data.tasks.map(row => row.id === id ? task : row) }
}
export function toggleImportance(data: Data, id: string): Data {
  const task = data.tasks.find(row => row.id === id)
  if (!task || task.someday || !task.date || task.completed || task.deletedAt) return data
  return updateTask(data, id, row => ({ ...row, important: !row.important }))
}
export function restore(task: Task, fromTrash = false): Task {
  return fromTrash ? { ...task, deletedAt: null } : { ...task, completed: false, completedAt: null }
}