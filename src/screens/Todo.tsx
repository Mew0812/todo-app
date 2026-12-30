import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { DndContext, DragOverlay, pointerWithin, rectIntersection, useDraggable, useDroppable,
  type CollisionDetection, type DragEndEvent } from '@dnd-kit/core'
import { Check, Star, Trash2 } from 'lucide-react'
import { formatDate, futureDates, localDate, type Data, type Tab, type Task } from '../data/model'
import { useLongPressSensors } from '../components/SortableRows'

import { useSubtasks } from '../components/useSubtasks'

type Destination = {
  date?: string; index: number;
  tasks: Task[]
}
const collision: CollisionDetection = args => {
  const valid = args.droppableContainers.filter(container => Boolean(container.data.current?.date)
    === Boolean(args.active.data.current?.date))
  const options = { ...args, droppableContainers: valid }
  const pointer = args.pointerCoordinates
  if (!pointer) return rectIntersection(options)
  // Project side margins onto the list, keeping the pointer's vertical position.
  const bounds = valid.map(zone => args.droppableRects.get(zone.id)).find(rect => rect && rect.width > 0)
  if (!bounds) return []
  const x = Math.max(bounds.left, Math.min(pointer.x, bounds.right))
  const hits = pointerWithin({ ...options, pointerCoordinates: { x, y: pointer.y } })
  if (hits.length) return hits

  // Keep a vertical overshoot attached to the nearest end of a visible list.
  // Real drop zones (including empty dates) win first.
  let closest: { id: typeof args.active.id; distance: number } | undefined
  for (const container of valid) {
    const target = container.data.current
    const rect = args.droppableRects.get(container.id)
    if (!target?.edge || !rect) continue
    const distance = target.edge === 'start' ? rect.top - pointer.y : pointer.y - rect.bottom
    if (distance >= 0 && (!closest || distance < closest.distance)) closest = { id: container.id, distance }
  }
  return closest ? [{ id: closest.id }] : []
}

export function HistoryRows({ tasks, onOpen, onRestore, onRemove }:
  { tasks: Task[]; onOpen: (task: Task) => void; onRestore: (task: Task) => void; onRemove?: (task: Task) => void }) {
  return <div className="history-list">{tasks.map(task => <div className="history-row" key={task.id}>
    <button className="text-button" onClick={() => onOpen(task)} aria-label={task.title}>{task.title}<time dateTime={task.completedAt!}>{localDate(new Date(task.completedAt!))}</time></button>
    <button className="soft" onClick={() => onRestore(task)}>戻す</button>
    {onRemove && <button className="danger" onClick={() => onRemove(task)}>削除</button>}
  </div>)}</div>
}

export type Actions = {
  starItem: (task: Task, id: string) => void
  deleteItem: (task: Task, id: string) => void
  restoreItem: (task: Task, id: string) => void
  purgeItem: (task: Task, id: string) => void
  subtask: (task: Task, id: string, checked: boolean) => void
  open: (task: Task) => void; complete: (task: Task) => void; remove: (task: Task) => void; importance: (task: Task) => void
}

export function Card({ task, actions, animation, showImportance = false }: { task: Task; actions?: Actions; animation?: string; showImportance?: boolean }) {
  const { pending, fade } = useSubtasks(task.checklist)
  return <article className={`task-card ${showImportance ? 'with-importance' : ''} ${showImportance && task.important ? 'important' : ''} ${animation ?? ''}`}>
    <button className="icon-button complete" aria-label="完了にする" tabIndex={actions ? 0 : -1}
      onClick={() => actions?.complete(task)}><span><Check size={13} /></span></button>
    <div className="task-copy">
      <button className="text-button task-name" tabIndex={actions ? 0 : -1}
        onClick={() => actions?.open(task)}>{task.title}</button>
    </div>
    {showImportance && <button className="icon-button star" aria-label="重要" aria-pressed={task.important}
      tabIndex={actions ? 0 : -1} onClick={() => actions?.importance(task)}><Star size={19} fill={task.important ? 'currentColor' : 'none'} /></button>}
    <button className="icon-button delete" aria-label="削除" tabIndex={actions ? 0 : -1}
      onClick={() => actions?.remove(task)}><Trash2 size={18} /></button>
    {pending.length > 0 && <div className="subtasks">
      {pending.map(item => <div key={item.id}
        className={['subtask-row', item.important && 'important', item.checked && 'leaving'].filter(Boolean).join(' ')}
        onMouseDown={event => event.stopPropagation()} onTouchStart={event => event.stopPropagation()}
        onClick={event => event.stopPropagation()}>
        <label>
          <input type="checkbox" disabled={!actions || item.checked} checked={item.checked}
            onChange={() => { fade(item.id); actions?.subtask(task, item.id, true) }} />
          <span>{item.title}</span>
        </label>
        <button className="icon-button star" aria-label={item.title + 'の重要'} aria-pressed={!!item.important}
          tabIndex={actions ? 0 : -1} onClick={() => actions?.starItem(task, item.id)}>
          <Star size={19} fill={item.important ? 'currentColor' : 'none'} />
        </button>
        <button className="icon-button delete" aria-label={item.title + 'を削除'} tabIndex={actions ? 0 : -1}
          onClick={() => actions?.deleteItem(task, item.id)}><Trash2 size={18} /></button>
      </div>)}
    </div>}
  </article>
}

function DragCard({ task, actions, animation, destination, showTargets, showImportance }:
  { task: Task; actions: Actions; animation?: string; destination: Destination; showTargets: boolean; showImportance: boolean }) {
  const { date, index } = destination
  const drag = useDraggable({ id: 'task:' + task.id, data: { task, date } })
  return <div className="drag-slot" id={'task-card-' + task.id}>
    <div ref={drag.setNodeRef} data-drag-row className="drag-card"
      style={drag.isDragging ? { opacity: .35, pointerEvents: 'none' } : undefined}
      {...drag.attributes} {...drag.listeners}
      onKeyDown={event => { if (event.target === event.currentTarget) drag.listeners?.onKeyDown?.(event) }}
      onContextMenu={event => event.preventDefault()}
      onClick={event => { if (!(event.target as Element).closest('button')) actions.open(task) }}>
      <Card task={task} actions={actions} animation={animation} showImportance={showImportance} />
    </div>
    {showTargets && <>
      <DropZone id={'before:' + task.id} destination={destination} edge={index === 0 ? 'start' : undefined}
        className="card-target target-before" />
      <DropZone id={'after:' + task.id} destination={{ ...destination, index: index + 1 }}
        edge={index === destination.tasks.length - 1 ? 'end' : undefined} className="card-target target-after" />
    </>}
  </div>
}

function DropZone({ id, destination, children, className, edge }:
  { id: string; destination: Destination; children?: ReactNode; className?: string; edge?: 'start' | 'end' }) {
  const { setNodeRef, isOver } = useDroppable({ id, data: edge ? { ...destination, edge } : destination })
  return <div ref={setNodeRef} className={(className ?? '') + (isOver ? ' drop-active' : '')}>
    {children}{isOver && <span className="drop-line" aria-hidden="true" />}
  </div>
}

export function Todo({ data, tab, today, visible, completed, onAddDate, move, actions, onDragState,
  restore, animations, completedOpen, onCompletedToggle }:
  { data: Data; tab: Tab; today: string; visible: Task[]; completed: Task[];
    onAddDate: (date: string, anchor: HTMLElement) => void; move: (task: Task, before?: string, date?: string) => void; actions: Actions
    restore: (task: Task) => void; animations: Record<string, string>; completedOpen: boolean
    onCompletedToggle: (open: boolean) => void; onDragState: (active: boolean) => void }) {
  const [dragging, setDragging] = useState<Task | null>(null)
  const sensors = useLongPressSensors()
  const finished = tab === '今日' ? data.tasks.flatMap(task => task.deletedAt ? [] :
    task.checklist.filter(item => !item.deletedAt && item.checked && item.completedAt && localDate(new Date(item.completedAt)) === today)
      .map(item => ({ task, item }))) : []
  const count = completed.length + finished.length
  const future = tab === '明日以降'
  const dates = useMemo(() => future ? futureDates(today) : [], [future, today])
  const byDate = useMemo(() => {
    const result = new Map<string, Task[]>()
    if (future) for (const task of visible) {
      if (!task.date) continue
      const rows = result.get(task.date) ?? []
      rows.push(task)
      result.set(task.date, rows)
    }
    for (const rows of result.values()) rows.sort((a, b) => a.order - b.order)
    return result
  }, [future, visible])
  const [dragSession, setDragSession] = useState(0)
  useEffect(() => {
    if (!dragging) return
    function cancel() {
      reset()
      setDragSession(value => value + 1)
    }
    function visibility() { if (document.hidden) cancel() }
    window.addEventListener('blur', cancel)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', cancel)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [dragging])

  function reset() { onDragState(false); setDragging(null) }
  function finish({ active, over }: DragEndEvent) {
    reset()
    if (!over) return
    const task = active.data.current?.task as Task
    const target = over.data.current as Destination
    if (!task || !target) return
    const remaining = target.tasks.filter(row => row.id !== task.id)
    const former = target.tasks.findIndex(row => row.id === task.id)
    const index = target.index - (former >= 0 && former < target.index ? 1 : 0)
    if (former !== index || (future && target.date !== task.date)) move(task, remaining[index]?.id, target.date)
  }

  function sortTasks(tasks: Task[]) {
    return tasks.sort((a, b) => a.order - b.order)
  }

  function taskList(target: Destination) {
    const { tasks } = target
    return <div className="task-list">
      {tasks.map((task, index) => <DragCard key={task.id} task={task} actions={actions}
        destination={{ ...target, index }} animation={animations[task.id]} showTargets={Boolean(dragging)} showImportance={tab !== '将来'} />)}
    </div>
  }

  return <>
    {!future && !visible.length && <div className="empty">
      <span className="empty-icon"><Check size={27} /></span>
      <p>{tab === '将来' ? '将来のタスクはありません' : '今日のタスクはありません'}</p>
    </div>}
    <DndContext key={dragSession} sensors={sensors} collisionDetection={collision} onDragEnd={finish} onDragCancel={reset}
      autoScroll={{ threshold: { x: 0, y: 0.16 }, acceleration: 14 }}
      onDragStart={({ active }) => {
        onDragState(true)
        setDragging(active.data.current?.task)
      }}>
      {future ? dates.map(date => {
        const tasks = byDate.get(date) ?? []
        const target = { date, tasks, index: 0 }
        return <section className="date-section" key={date} data-date={date}>
          <DropZone id={'date:' + date} destination={target} className="date-target date-header">
            <h2 className="date-heading"><button onClick={event => {
              if (!dragging) onAddDate(date, event.currentTarget)
            }}>{formatDate(date)}</button></h2>
          </DropZone>
          {tasks.length > 0 && taskList(target)}
        </section>
      }) : taskList({ index: 0, tasks: sortTasks(visible.slice()) })}
      <DragOverlay dropAnimation={{ duration: 200, easing: 'ease-out' }}>
        {dragging && <div className="floating-card" aria-hidden="true"><Card task={dragging} showImportance={tab !== '将来'} /></div>}
      </DragOverlay>
    </DndContext>
    {tab === '今日' && count > 0 && <details className="today-completed" open={completedOpen}
      onToggle={event => onCompletedToggle(event.currentTarget.open)}>
      <summary>完了済み（{count}件）</summary>
      <HistoryRows tasks={completed} onOpen={actions.open} onRestore={restore} onRemove={actions.remove} />
      <div className="history-list">{finished.map(({ task, item }) =>
        <div className="history-row" key={JSON.stringify([task.id, item.id])}>
          <button className="text-button" onClick={() => actions.open(task)}>
            <small className="parent-name">{task.title}</small>{item.title}
          </button>
          <button className="soft" onClick={() => actions.subtask(task, item.id, false)}>戻す</button>
          <button className="icon-button delete" aria-label={item.title + 'を削除'}
            onClick={() => actions.deleteItem(task, item.id)}><Trash2 size={18} /></button>
        </div>)}</div>
    </details>}
  </>
}
