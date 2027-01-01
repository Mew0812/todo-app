import { useEffect, useRef, useState } from 'react'
import { CalendarDays, CalendarRange, Check, Plus, Settings2, Sparkles } from 'lucide-react'
import { useViewport } from './components/useViewport'
import { useAddScroll } from './components/useAddScroll'
import { useScreenSwipe } from './components/useScreenSwipe'
import { addTask, belongs, changeDate, formatDate, futureRange, iso, localDate, moveSomeday, moveWithinDate, moveTomorrowToToday, nextMidnight, offsetDate, preserveTomorrowMoves, tabs, toggleImportance, updateTask, restore as restoreTask, retention, setSubtask, trashItem,
  type Data, type Tab, type Task } from './data/model'
import { jsonRecoveryKey, readLocalValue, readBackup, update, type Change } from './data/storage'
import { Settings } from './screens/Settings'
import { useCloudBackup } from './cloud/useCloudBackup'
import { CloudBackupPanel } from './cloud/CloudBackupPanel'
import { AddTask, TaskDetail } from './screens/TaskSheets'
import { Todo, type Actions } from './screens/Todo'

type Detail = { task: Task; snapshot: Data }
type Leaving = { task: Task; tab: Tab }
const newest = (a: string | null, b: string | null) => (b ?? '').localeCompare(a ?? '')
const tabIcons = { 今日: CalendarDays, 明日以降: CalendarRange, 将来: Sparkles }

export default function App() {
  const [data, setData] = useState<Data>()
  const [today, setToday] = useState(localDate)
  const [tab, setTab] = useState<Tab>('今日')
  const [settings, setSettings] = useState(false)
  const [adding, setAdding] = useState<{ date?: string }>()
  const list = useRef<HTMLDivElement>(null)
  const addScroll = useAddScroll(Boolean(adding), list)
  const [completedOpen, setCompletedOpen] = useState(false)
  const [detail, setDetail] = useState<Detail>()
  const [undo, setUndo] = useState<{ task: Task; itemId?: string }>()
  const detailUndo = useRef<((id: string) => void) | null>(null)
  const [dragging, setDragging] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [backupDismissed, setBackupDismissed] = useState(false)
  const [animations, setAnimations] = useState<Record<string, string>>({})
  const [leaving, setLeaving] = useState<Record<string, Leaving>>({})
  const cloud = useCloudBackup(Boolean(data), restored => {
    setData(restored)
    setToday(localDate())
    resetAfterRestore()
  })
  const direction = useRef<string | undefined>(undefined)
  const overlay = Boolean(settings || adding || detail)
  useViewport(overlay)
  const swipe = useScreenSwipe(list, tab, overlay || !data, next => {
    direction.current = tabs.indexOf(next) < tabs.indexOf(tab) ? 'today-content' : 'future-content'
    setTab(next)
  })
  const animationTimers = useRef(new Map<string, number>())
  const undoTimer = useRef<number>(undefined)
  const refreshRef = useRef<() => void>(() => {})

  async function save(change?: Change, snapshotKey?: string) {
    try {
      const next = await update(change, snapshotKey)
      setData(next)
      setToday(localDate())
      setError('')
      return next
    } catch (cause) {
      console.error(cause)
      setError('端末への保存に失敗しました。空き容量とブラウザの設定を確認して、もう一度お試しください。')
    }
  }
  refreshRef.current = () => { void save() }
  useEffect(() => {
    let midnight: number
    let lastDay = localDate()
    const refresh = () => {
      lastDay = localDate()
      if (!document.hidden) refreshRef.current()
      window.clearTimeout(midnight)
      midnight = window.setTimeout(refresh, Math.max(1, nextMidnight() - Date.now()))
    }
    refresh()
    const timer = window.setInterval(() => {
      const day = localDate()
      if (lastDay !== day) refresh()
    }, 30_000)
    window.addEventListener('pageshow', refresh)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(timer)
      clearTimeout(midnight)
      clearTimeout(undoTimer.current)
      for (const timeout of animationTimers.current.values()) clearTimeout(timeout)
      window.removeEventListener('pageshow', refresh)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [])

  if (!data) return <main className="loading">{error ? <><p role="alert">{error}</p>
    <button className="soft" onClick={() => save()}>再試行</button></> : '読み込み中…'}</main>

  const view = detail?.snapshot ?? data
  const active = view.tasks.filter(task => !task.deletedAt && !task.completed)
  const completed = view.tasks.filter(task => !task.deletedAt && task.completed)
    .sort((a, b) => newest(a.completedAt, b.completedAt))
  const trash = view.tasks.filter(task => task.deletedAt).sort((a, b) => newest(a.deletedAt, b.deletedAt))
  const rangeEnd = tab === '明日以降' ? futureRange(today).end : undefined
  const visible = active.filter(task => belongs(task, tab, today, rangeEnd))
  for (const row of Object.values(leaving)) {
    if (row.tab === tab && belongs(row.task, tab, today) && !visible.some(task => task.id === row.task.id)) visible.push(row.task)
  }
  const visibleCompleted = completed.filter(task => !leaving[task.id])
  const remind = !backupDismissed && Date.now() - Date.parse(data.settings.lastBackup ?? data.settings.createdAt) >= retention
  function patch(id: string, apply: (task: Task) => Task) {
    return save(current => updateTask(current, id, apply))
  }
  function animate(id: string, name: 'entering' | 'leaving') {
    setAnimations(current => ({ ...current, [id]: name }))
    clearTimeout(animationTimers.current.get(id))
    const timer = window.setTimeout(() => {
      animationTimers.current.delete(id)
      setAnimations(current => {
        if (current[id] !== name) return current
        const next = { ...current }
        delete next[id]
        return next
      })
    }, 220)
    animationTimers.current.set(id, timer)
  }
  function offerUndo(task: Task, itemId?: string) {
    setUndo({ task, itemId })
    clearTimeout(undoTimer.current)
    undoTimer.current = window.setTimeout(() => setUndo(undefined), 2000)
  }
  async function leave(task: Task, remove: boolean) {
    if (leaving[task.id]) return
    setLeaving(current => ({ ...current, [task.id]: { task, tab } }))
    animate(task.id, 'leaving')
    window.setTimeout(() => setLeaving(current => {
      const next = { ...current }
      delete next[task.id]
      return next
    }), 205)
    const time = iso()
    const saved = await patch(task.id, row => remove ? { ...row, deletedAt: time }
      : { ...row, completed: true, completedAt: time })
    if (saved && remove && !task.completed) offerUndo(task)
  }
  async function restore(task: Task, fromTrash = false) {
    const saved = await patch(task.id, row => restoreTask(row, fromTrash))
    if (saved) {
      if (saved.tasks.some(row => row.id === task.id && belongs(row, tab, today))) animate(task.id, 'entering')
      if (undo?.task.id === task.id && !undo.itemId) setUndo(undefined)
    }
  }
  async function exportData() {
    const saved = await save(current => ({ ...current, settings: { ...current.settings, lastBackup: iso() } }))
    if (!saved) return
    download(saved, 'mytodo-' + today + '.json')
  }
  async function exportRecovery() {
    try {
      const recovery = await readLocalValue<Data>(jsonRecoveryKey)
      if (recovery) download(recovery, 'mytodo-before-import.json')
      else setMessage('JSON復元前の退避データはありません。')
    } catch {
      setError('退避データの読み込みに失敗しました。')
    }
  }
  function download(saved: Data, filename: string) {
    const url = URL.createObjectURL(new Blob([JSON.stringify(saved, null, 2)], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    document.body.append(anchor)
    anchor.click()
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }
  async function importData(file: File) {
    try {
      const imported = readBackup(await file.text())
      if (!confirm('現在のタスク・設定をすべてバックアップの内容で置き換えますか？')) return
      if (await save(current => preserveTomorrowMoves(current, imported), jsonRecoveryKey)) {
        resetAfterRestore()
        setMessage('バックアップを復元しました')
      }
    } catch {
      setMessage('バックアップを読み込めません。MyTodoから書き出したJSONファイルを選んでください。')
    }
  }

  function resetAfterRestore() {
    setUndo(undefined)
    setBackupDismissed(false)
    setCompletedOpen(false)
    setLeaving({})
    setAnimations({})
  }

  const actions: Actions = {
    open: task => setDetail({ task, snapshot: data }), complete: task => leave(task, false), remove: task => leave(task, true),
    starItem: (task, id) => { void patch(task.id, row => ({
      ...row, checklist: row.checklist.map(item => item.id === id ? { ...item, important: !item.important } : item),
    })) },
    deleteItem: async (task, id) => {
      const saved = await patch(task.id, row => ({ ...row, checklist: trashItem(row.checklist, id, iso()) }))
      const deleted = saved?.tasks.find(row => row.id === task.id)?.checklist.find(item => item.id === id)
      if (deleted && !deleted.checked) offerUndo(task, id)
    },
    restoreItem: async (task, id) => {
      const saved = await patch(task.id, row => ({ ...row, checklist: trashItem(row.checklist, id) }))
      if (saved && undo?.task.id === task.id && undo.itemId === id) setUndo(undefined)
    },
    purgeItem: (task, id) => { void patch(task.id, row => ({
      ...row, checklist: row.checklist.filter(item => item.id !== id || !item.deletedAt),
    })) },
    subtask: (task, id, checked) => { void patch(task.id, row => ({
      ...row, checklist: setSubtask(row.checklist, id, checked),
    })) },
    importance: task => { void save(current => toggleImportance(current, task.id)) },
  }

  const tomorrow = offsetDate(today, 1)
  const moved = view.settings.tomorrowMoves?.includes(today)
  return <div className="app">
    <div ref={list} className={overlay ? "page-scroll locked" : "page-scroll"}>
      <header className="app-header">
        <div className="brand"><span className="brand-mark"><Check size={17} strokeWidth={3} /></span><span>MyTodo</span></div>
        <button className="icon-button settings-button" aria-label="設定" onClick={() => setSettings(true)}><Settings2 size={20} /></button>
      </header>
      <main {...swipe.handlers} className="main">
        <div className="page-title">
          <h1>{tab}</h1>
          {tab === '今日' && <span>{formatDate(today)}</span>}
          {tab === '明日以降' && <button type="button" className="soft move-tomorrow"
            disabled={dragging || moved || !visible.some(task => task.date === tomorrow)}
            onClick={() => {
              const clickedAt = new Date()
              const clickedDay = localDate(clickedAt)
              if (offsetDate(clickedDay, 1) !== tomorrow) { void save(); return }
              void save(current => localDate() === clickedDay ? moveTomorrowToToday(current, clickedAt) : current)
            }}>{moved ? '移動済み' : '今日へ移動'}</button>}
        </div>
        {remind && <div className="backup-reminder"><button onClick={() => setSettings(true)}>JSONバックアップを保存する</button>
          <button className="icon-button" aria-label="案内を閉じる" onClick={() => setBackupDismissed(true)}>×</button></div>}
        <div key={tab} className={direction.current}>
          <Todo onDragState={active => { setDragging(active); swipe.onDragState(active) }} data={view} tab={tab} today={today} visible={visible}
            completed={visibleCompleted} completedOpen={completedOpen} onCompletedToggle={setCompletedOpen}
            restore={restore} animations={animations}
            onAddDate={(date, anchor) => { addScroll.capture(anchor); setAdding({ date }) }}
            move={async (task, before, date) => {
              const saved = await save(current => tab === '将来' ? moveSomeday(current, task.id, before) : date
                ? (date > localDate() ? moveWithinDate(current, task.id, date, before) : current)
                : moveWithinDate(current, task.id, today, before))
              if (saved) animate(task.id, 'entering')
            }}
            actions={actions} />
        </div>
      </main>
    </div>
    {!overlay && <nav className="page-tabs" aria-label="ページ切り替え">
      {tabs.map(page => {
        const Icon = tabIcons[page]
        return <button key={page} type="button" aria-current={tab === page ? 'page' : undefined}
          onClick={() => swipe.select(page)}><Icon size={21} aria-hidden="true" /><span>{page}</span></button>
      })}
      <div className="add-slot">{tab !== '明日以降' && <button className="fab" aria-label="タスクを追加"
        onClick={() => { addScroll.capture(); setAdding({}) }}><Plus size={26} /></button>}</div>
    </nav>}
    {settings && <Settings data={view} onClose={() => setSettings(false)} trash={trash}
      undated={active.filter(task => task.date === null && !task.someday)} taskActions={actions}
      restore={restore}
      purge={task => save(current => ({ ...current, tasks: current.tasks.filter(row => row.id !== task.id || !row.deletedAt) }))}
      onExport={exportData} onRecovery={exportRecovery} onImport={importData}
      cloudBackup={<CloudBackupPanel key={cloud.user?.id ?? 'guest'} cloud={cloud} />} />}
    {adding && <AddTask tab={tab} today={today} initialDate={adding.date} onClose={() => setAdding(undefined)}
      onAdd={async task => {
        const saved = await save(current => addTask(current, task, tab === '今日' && task.date === localDate()))
        if (saved && belongs(task, tab, today)) {
          if (adding.date === task.date) addScroll.reveal(task.id)
          animate(task.id, 'entering')
        }
        return Boolean(saved)
      }} />}
    {detail && <TaskDetail key={detail.task.id} task={detail.task} today={today}
      undoRef={detailUndo} onDeletePending={id => offerUndo(detail.task, id)}
      onClose={() => setDetail(undefined)}
      onSave={changes => patch(detail.task.id, row => {
        if (row.deletedAt || (row.completed && !changes.checklist)) return row
        return { ...(changes.date ? changeDate(row, changes.date) : row), ...changes }
      })} />}
    {(error || message || undo) && <div className="toast" role={error ? 'alert' : 'status'}>
      <span>{error || message || '削除しました'}</span>
      {error || message ? <button onClick={() => { setError(''); setMessage('') }}>閉じる</button>
        : undo && <button onClick={() => {
          if (!undo.itemId) void restore(undo.task, true)
          else if (detail?.task.id === undo.task.id && detailUndo.current) {
            detailUndo.current(undo.itemId)
            setUndo(undefined)
          } else actions.restoreItem(undo.task, undo.itemId)
        }}>元に戻す</button>}
    </div>}
  </div>
}
