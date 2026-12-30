import { useImperativeHandle, useRef, useState, type Ref } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { formatDate, iso, localDate, offsetDate, setSubtask, trashItem, type Data, type Tab, type Task } from '../data/model'
import { DatePicker } from '../components/DatePicker'
import { Sheet } from '../components/Sheet'
import { SortableRows } from '../components/SortableRows'

import { useSubtasks } from '../components/useSubtasks'

export function AddTask({ tab, today, initialDate, onClose, onAdd }:
  { tab: Tab; today: string; initialDate?: string; onClose: () => void; onAdd: (task: Task) => Promise<boolean> }) {
  const future = tab === '明日以降'
  const someday = tab === '将来'
  const [busy, setBusy] = useState(false)
  const submitting = useRef(false)
  const minimum = future ? offsetDate(today, 1) : today
  return <Sheet title="タスクを追加" compact onClose={onClose}>
    <form className="form-stack" onSubmit={async event => {
      event.preventDefault()
      if (submitting.current) return
      const form = new FormData(event.currentTarget)
      const title = String(form.get('title')).trim()
      const date = someday ? null : String(form.get('date') ?? '')
      if (!title || (!someday && (!date || date < minimum))) return
      submitting.current = true
      setBusy(true)
      const now = iso()
      const success = await onAdd({
        id: crypto.randomUUID(), title, date, someday: someday ? true : undefined,
        groupId: null,
        important: false, note: String(form.get('note') ?? ''), checklist: [],
        createdAt: now, updatedAt: now, completedAt: null, deletedAt: null, completed: false, order: 0,
      })
      if (success) {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
        onClose()
      } else {
        submitting.current = false
        setBusy(false)
      }
    }}>
      <label>タスク名<input name="title" placeholder="やることを入力" required
        data-sheet-autofocus={!future || initialDate ? '' : undefined} enterKeyHint="done" /></label>
      {future && <label>予定日<input type="date" name="date" min={minimum} defaultValue={initialDate} required /></label>}
      <details>
        <summary onPointerDown={event => event.preventDefault()}>詳細設定</summary>
        <div className="form-stack disclosure-body">
          {!future && !someday && <label>予定日<input type="date" name="date" min={minimum} defaultValue={today} required
            onInvalid={event => { const details = event.currentTarget.closest('details'); if (details) details.open = true }} /></label>}
          <label>メモ<textarea name="note" rows={3} /></label>
        </div>
      </details>
      <button className="primary" disabled={busy}>追加</button>
    </form>
  </Sheet>
}

export function TaskDetail({ task, today, onClose, onSave, undoRef, onDeletePending }:
  { undoRef: Ref<(id: string) => void>; onDeletePending: (id: string) => void
    task: Task; today: string; onClose: () => void; onSave: (patch: Partial<Task>) => Promise<Data | undefined> }) {
  const [draft, setDraft] = useState(task)
  const [name, setName] = useState(task.title)
  const [newItem, setNewItem] = useState('')
  const [picker, setPicker] = useState(false)
  const [changingDate, setChangingDate] = useState(false)
  const listInput = useRef<HTMLInputElement>(null)
  const { pending, fade } = useSubtasks(draft.checklist)
  const live = draft.checklist.filter(item => !item.deletedAt)
  const done = live.filter(item => item.checked)
  useImperativeHandle(undoRef, () => id => edit({ checklist: trashItem(draft.checklist, id) }))
  function removeItem(id: string, checked: boolean) {
    edit({ checklist: trashItem(draft.checklist, id, iso()) })
    if (!checked) onDeletePending(id)
  }
  const readOnly = draft.completed
  const showToday = draft.someday || !draft.date || draft.date > today
  const pendingEdits = useRef(new Map<keyof Task, Partial<Task>>())
  async function saveEdit(patch: Partial<Task>) {
    const keys = Object.keys(patch) as (keyof Task)[]
    for (const key of keys) pendingEdits.current.set(key, patch)
    if (await onSave(patch)) {
      for (const key of keys) {
        if (pendingEdits.current.get(key) === patch) pendingEdits.current.delete(key)
      }
    }
  }
  async function closeDetail() {
    if (picker) { setPicker(false); return }
    if (pendingEdits.current.size) {
      const retry = Object.assign({}, ...pendingEdits.current.values())
      await saveEdit(retry)
      if (pendingEdits.current.size) return
    }
    onClose()
  }
  function edit(patch: Partial<Task>) {
    setDraft(current => ({ ...current, ...patch }))
    void saveEdit(patch)
  }
  async function schedule(date: string | null) {
    if (readOnly || changingDate || (date !== null && date < localDate())) return
    setChangingDate(true)
    const patch: Partial<Task> = { date, someday: date === null ? true : undefined }
    if (await onSave(patch)) setDraft(current => ({ ...current, ...patch }))
    setChangingDate(false)
  }
  return <Sheet title="タスクの詳細" onClose={closeDetail}>
    <div className="form-stack detail-fields">
      <label>タスク名<input value={name} readOnly={readOnly} enterKeyHint="done" onBlur={() => setName(draft.title)}
        onChange={event => {
          setName(event.target.value)
          const title = event.target.value.trim()
          if (title) edit({ title })
        }} /></label>
      <div className="detail-meta">
        <button type="button" className="soft" disabled={readOnly || changingDate}
          onClick={() => setPicker(true)}>{draft.someday ? '実施日を決める' : formatDate(draft.date)}</button>
        {!readOnly && <>
          <button type="button" className="soft" disabled={changingDate}
            onClick={() => schedule(offsetDate(localDate(), showToday ? 0 : 1))}>{showToday ? '今日' : '明日'}</button>
          {!draft.someday && <button type="button" className="soft" disabled={changingDate}
            onClick={() => schedule(null)}>将来</button>}
        </>}
      </div>
      <section className="detail-section">
        <h3>メモ</h3>
        <textarea className="disclosure-body" aria-label="メモ" value={draft.note} readOnly={readOnly} rows={5}
          onChange={event => edit({ note: event.target.value })} />
      </section>
      <section className="detail-section">
        <h3>サブタスク {live.length > 0 &&
          <span className="muted">{done.length}/{live.length}</span>}</h3>
        <div className="disclosure-body">
          {readOnly ? pending.map(item => <div key={item.id} className="checklist-row">
            <input type="checkbox" checked={item.checked} disabled /><span>{item.title}</span>
          </div>) : <SortableRows items={pending} onMove={rows => {
            let index = 0
            const active = rows.filter(item => !item.checked)
            edit({ checklist: draft.checklist.map(item => item.checked || item.deletedAt ? item : active[index++]) })
          }}
            render={item => <div className={item.checked ? 'checklist-row leaving' : 'checklist-row'}>
              <input type="checkbox" aria-label={item.title || '項目をチェック'} checked={item.checked}
                onTouchStart={event => event.stopPropagation()} onMouseDown={event => event.stopPropagation()}
                onChange={() => { fade(item.id); edit({ checklist: setSubtask(draft.checklist, item.id, true) }) }} />
              <input value={item.title} aria-label="チェック項目名" enterKeyHint="done"
                onChange={event => edit({ checklist: draft.checklist.map(row => row.id === item.id
                  ? { ...row, title: event.target.value } : row) })} />
              <button type="button" className="icon-button" aria-label="項目を削除"
                onMouseDown={event => event.stopPropagation()} onTouchStart={event => event.stopPropagation()}
                onClick={() => removeItem(item.id, false)}><Trash2 size={17} /></button>
            </div>} />}
          {!readOnly && <form className="inline-form" onSubmit={event => {
            event.preventDefault()
            if (!newItem.trim()) return
            edit({ checklist: [...draft.checklist, { id: crypto.randomUUID(), title: newItem.trim(), checked: false }] })
            setNewItem('')
            listInput.current?.focus()
          }}><input ref={listInput} value={newItem} aria-label="新しい項目" placeholder="項目を追加" enterKeyHint="done"
            onKeyDown={event => { if (event.key === 'Enter') event.stopPropagation() }}
            onChange={event => setNewItem(event.target.value)} />
            <button className="icon-button" aria-label="チェック項目を追加"><Plus /></button></form>}
          {done.length > 0 && <details className="done-items">
            <summary>完了済み（{done.length}件）</summary>
            {done.map(item => <div className="checklist-row" key={item.id}>
              <span>{item.title}</span>
              <button className="soft" onClick={() => edit({ checklist: setSubtask(draft.checklist, item.id, false) })}>戻す</button>
              <button className="icon-button delete" aria-label={item.title + 'を削除'}
                onClick={() => removeItem(item.id, true)}><Trash2 size={18} /></button>
            </div>)}
          </details>}
        </div>
      </section>
    </div>
    {picker && <DatePicker today={today} value={draft.date}
      onChange={schedule}
      onSomeday={draft.someday ? undefined : () => schedule(null)}
      onClose={() => setPicker(false)} />}
  </Sheet>
}
